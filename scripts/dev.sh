#!/bin/bash
# One-command local dev: start Anvil, deploy the v1 contracts, then run the web app.
# The web app already points at the deterministic Anvil addresses in lib/contracts.ts. 
set -e 
cd "$(dirname "$0")/.." 

export PATH="$PATH:$HOME/.foundry/bin" # forge/cast may not be on PATH in a fresh shell 

ANVIL_PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 
DEPLOY_PK=${PRIVATE_KEY:-$ANVIL_PK} 

if ! curl -s -X POST http://localhost:8545 -H "Content-Type: application/json" \
  --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' >/dev/null 2>&1; then
  echo "starting anvil…"
  anvil --silent > /tmp/openshop-anvil.log 2>&1 &
  for i in $(seq 1 30); do
    curl -s -X POST http://localhost:8545 -H "Content-Type: application/json" \
      --data '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' >/dev/null 2>&1 && break
    sleep 0.5
  done
fi

# EntryPoint v0.8 (L0) is pre-deployed on Base Sepolia but NOT on a fresh anvil — deploy it first. 
EP=$(cast code 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108 --rpc-url http://localhost:8545 2>/dev/null || true) 
if [ -z "$EP" ] || [ "$EP" = "0x" ]; then 
  echo "deploying EntryPoint (local anvil)…" 
  PRIVATE_KEY=$DEPLOY_PK \
    forge script script/DeployEntryPoint.s.sol:DeployEntryPoint --rpc-url http://localhost:8545 --broadcast >/dev/null 
fi 

echo "deploying contracts…" 
ENTRY_POINT=${ENTRY_POINT:-$(python3 - <<'EOF' 
import json,os 
p='broadcast/DeployEntryPoint.s.sol/31337/run-latest.json' if os.path.exists('broadcast/DeployEntryPoint.s.sol/31337/run-latest.json') else None 
print(json.load(open(p))['transactions'][0]['contractAddress'] if p else '') 
EOF 
)} \
PRIVATE_KEY=$DEPLOY_PK \
  forge script script/Deploy.s.sol:Deploy --rpc-url http://localhost:8545 --broadcast >/dev/null 

# Keep web + indexer pointed at the fresh deterministic addresses (anvil resets nonces per restart). 
node scripts/sync-local-addresses.mjs 

# Point the mobile app at local anvil too (LAN IP so a device/simulator can reach it; 
# EXPO_PUBLIC_* are inlined at bundle time — restart expo after changing these). 
LAN_IP=$(ipconfig getifaddr en0 2>/dev/null || echo localhost) 
python3 - "$LAN_IP" <<'EOF' 
import re,sys 
lan=sys.argv[1] 
p='mobile/.env.local'; t=open(p).read() if __import__('os').path.exists(p) else '' 
def upsert(k,v): 
    global t 
    pat=re.compile(rf'^{k}=.*$',re.M) 
    t = pat.sub(f'{k}={v}',t) if pat.search(t) else (t.rstrip('\n')+f'\n{k}={v}\n' if t else f'{k}={v}\n') 
upsert('EXPO_PUBLIC_CHAIN_ID','31337') 
upsert('EXPO_PUBLIC_RPC_URL',f'http://{lan}:8545') 
upsert('EXPO_PUBLIC_INDEXER_URL',f'http://{lan}:3007') 
upsert('EXPO_PUBLIC_MCP_URL',f'http://{lan}:3011/mcp') 
upsert('EXPO_PUBLIC_WEB_URL',f'http://{lan}:3000') 
open(p,'w').write(t) 
EOF 

# Shared env for the off-chain services below: local anvil RPC + deployed admin registry / KYC. 
read -r ESCROW ADMINREG KYCREG RESOLVER <<EOF 
$(node -e "const d=require('./broadcast/Deploy.s.sol/31337/run-latest.json');const g=n=>(d.transactions.find(x=>x.contractName===n)||{}).contractAddress||'';console.log(g('EscrowVault'),g('AdminRegistry'),g('KYCRegistry'),g('Resolver'))") 
EOF 

DEFAULT_ADMIN_ROLE=0x$(printf '0%.0s' {1..64}) # full bytes32 — chain.mjs encodes role strings as-is, so truncation would mis-hash probes. 

export RPC_URL=http://localhost:8545 CHAIN_ID=31337 ESCROW_ADDRESS=$ESCROW RESOLVER_ADDRESS=$RESOLVER 
export ADMIN_RPC_URL=$RPC_URL ADMIN_CHAIN_ID=$CHAIN_ID \
  ADMIN_CONTRACTS='[{"contract":"'"$ESCROW"'","roles":["'$DEFAULT_ADMIN_ROLE'"]},{"contract":"'"$KYCREG"'","roles":[]}]' # KYC roles enumerated via roleHolders instead of probing. 
export KYC_RPC_URL=$RPC_URL KYC_REGISTRY=$KYCREG 
export ADMIN_REGISTRY=${ADMIN_REGISTRY:-$ADMINREG} # admin/http.mjs requires the registry address explicitly 

LOGS=/tmp/openshop-dev; mkdir -p "$LOGS" 

# Local-only fallbacks so the services boot on a fresh anvil without extra setup (override via real env). 
export KYC_VERIFIER_PRIVATE_KEY=${KYC_VERIFIER_PRIVATE_KEY:-$DEPLOY_PK} # anvil acct 0 holds VERIFIER_ROLE after Deploy._wireRoles 
ADMINREG_ADDR=$ADMINREG 

start() { # start <name> <dir> <cmd...> — detached so this script can exit without killing them. 
  local name="$1"; shift; local dir="$1"; shift 
  ( cd "$dir" && nohup "$@" > "$LOGS/$name.log" 2>&1 & echo $! > "$LOGS/$name.pid" ) 
} 

pids="" 
for spec in \
  "indexer|services|node indexer/run.mjs" \
  "mcp|services|node mcp/http.mjs" \
  "auth|services|node auth/http.mjs" \
  "admin|services|node admin/http.mjs" \
  "kyc|services|node kyc/http.mjs" \
  "notify|services|node notify/run.mjs" \
  "bridge|services|node indexer/notify-bridge.mjs" \  ; do IFS='|' read -r n d c <<<"$spec"; start "$n" "$d" $c; pids="$pids $n"; done 

sleep 1 
for n in $pids; do printf '%s=%s ' "$n" "$(cat "$LOGS/$n.pid" 2>/dev/null)"; done; echo 

echo "" 
echo "OpenShop stack (logs in $LOGS):" 
echo "  chain    anvil      :8545   (chainId $(cast chain-id --rpc-url http://localhost:8545 2>/dev/null))" 
echo "  indexer           :3007     wallet/activity API (+ poll loop scanning anvil)" 
echo "  mcp               :3011/mcp BYO-AI agent endpoint (OPENSHOP_AGENT_TOKEN unset = loopback only)" 
echo "  auth              :3012     social/OAuth sign-in service (npm run auth:http)" 
echo "  admin             :3013     admin registry HTTP API (npm run admin:http)" 
echo "  kyc               :3014     KYC verifier HTTP API (npm run kyc:http)" 
echo "  notify            :3015     notifications API fed by the indexer bridge" 
echo "" 
echo "web        → http://localhost:3000   LAN: http://${LAN_IP}:3000 (EXPO_PUBLIC_* already set to ${LAN_IP})" 
echo "" 

# Services stay up after this shell exits; stop with: kill $(cat $LOGS/*.pid) and `pkill -f anvil`. 
cd web && npx next dev --webpack -H 0.0.0.0 -p 3000 # -H 0.0.0.0 (not the LAN IP) so it answers on BOTH localhost and LAN — mobile/.env.local points devices at the LAN IP. 

