#!/bin/bash
# One-command local dev: start Anvil, deploy the v1 contracts, then run the web app.
# The web app already points at the deterministic Anvil addresses in lib/contracts.ts.
set -e
cd "$(dirname "$0")/.."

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

echo "deploying contracts…"
PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
  forge script script/Deploy.s.sol:Deploy --rpc-url http://localhost:8545 --broadcast >/dev/null

echo "OpenShop web → http://localhost:3000 (chain 31337, RPC http://localhost:8545)"
cd web && npm run dev
