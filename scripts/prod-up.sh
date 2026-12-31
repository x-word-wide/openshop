#!/bin/bash
# Start (or restart) the OpenShop production stack from the canonical deploy tree.
#
# Run on the server from the checkout (e.g. /opt/openshop) after `git pull` and,
# when web code/env changed, `cd web && npm ci && npm run build`.
#
# Secrets/config live outside git:
#   /opt/openshop/.env                       (ANCHOR_*, DEPLOY_PRIVATE_KEY)
#   /opt/openshop/services/.env.production   (ADMIN_*, KYC_*, NOTIFY_*, INDEXER_*)
#   /opt/openshop/services/.env.auth         (AUTH_WEB_URL, TERMII_*)
#   /opt/openshop/web/.env.local             (NEXT_PUBLIC_* baked at build time)
#
# Every process runs from this one tree; stop them with:
#   pkill -f "/opt/openshop/services/"; pkill -f "next-server"
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

NODE="${NODE:-/home/ubuntu/node24/bin/node}"
[ -x "$NODE" ] || NODE="$(command -v node)"
WEB_NODE="${WEB_NODE:-$(command -v node)}"
LOG_DIR="${LOG_DIR:-/tmp}"

# Load service configuration (shell-compatible KEY=value files, chmod 600).
set -a
for f in "$ROOT/.env" "$ROOT/services/.env.production" "$ROOT/services/.env.auth"; do
  if [ -f "$f" ]; then . "$f"; fi
done
set +a

# Base Sepolia defaults; override in services/.env.production.
export CHAIN="${CHAIN:-sepolia}"
export RPC_URL="${RPC_URL:-https://base-sepolia-rpc.publicnode.com}"
export INDEXER_LOG_RANGE="${INDEXER_LOG_RANGE:-50000}"
export NOTIFY_PORT="${NOTIFY_PORT:-3015}"
export PORT="${PORT:-3007}"

# Stop existing processes started from this tree. Patterns are anchored to the
# executed program so a shell command that merely mentions a path/name is never killed.
stop_matching() {
  local pat="$1" pids
  pids="$(pgrep -f "$pat" || true)"
  if [ -n "$pids" ]; then kill $pids 2>/dev/null || true; fi
  sleep 0.2
  pids="$(pgrep -f "$pat" || true)"
  if [ -n "$pids" ]; then kill -9 $pids 2>/dev/null || true; fi
}

stop_matching "^[^ ]*node $ROOT/services/"
stop_matching "^[^ ]*node $ROOT/web/node_modules/next/dist/bin/next"
stop_matching "^next-server"

# Absolute paths keep each process self-identifying and let pgrep find it next time.
start_service() {
  local name="$1" entry="$2"
  nohup setsid "$NODE" "$ROOT/services/$entry" > "$LOG_DIR/svc-$name.log" 2>&1 < /dev/null &
}

start_service indexer indexer/run.mjs
start_service auth auth/http.mjs
start_service admin admin/http.mjs
start_service kyc kyc/http.mjs
start_service notify notify/run.mjs

( cd "$ROOT/web" && nohup setsid "$WEB_NODE" "$ROOT/web/node_modules/next/dist/bin/next" start -H 127.0.0.1 -p 3000 > "$LOG_DIR/next3000.log" 2>&1 < /dev/null & )

sleep 2
echo "OpenShop stack from $ROOT (logs in $LOG_DIR):"
ps -eo pid,ppid,args | grep -E "$ROOT/services/|$ROOT/web/node_modules/next/dist/bin/next|next-server" | grep -v grep || true
