# OpenShop Web

Next.js + viem + Tailwind client for the OpenShop v1 Shop surface. Money state is read
from on-chain events; no optimistic money updates (build plan §11).

## Run locally

```sh
# 1. contracts: start a local chain and deploy
cd ..                          # repo root
anvil                          # local Base fork / dev chain
PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
  forge script script/Deploy.s.sol:Deploy --rpc-url http://localhost:8545 --broadcast

# 2. web: point at the chain and start
cd web
NEXT_PUBLIC_RPC_URL=http://localhost:8545 npm run dev
```

Then set the deployed addresses in `lib/contracts.ts` (`CONTRACTS`). By default the app
targets Base Sepolia; set `NEXT_PUBLIC_RPC_URL` to a Base Sepolia RPC and fill in
mainnet/testnet addresses to use a public chain.

## What it does (v1)

- **Connect wallet** — RainbowKit (MetaMask, WalletConnect, Coinbase, in-app browsers).
  WalletConnect needs a project id: set `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID`
  (free from cloud.walletconnect.com). The injected connector (desktop MetaMask /
  mobile in-app browser) works without it.
- **Create agreement** — buyer + seller, amount (NGN→kobo), fee bps, dispute window.
  Decodes the `Created` event to surface the `agreementId`.
- **Deal room** — reads `fundedAmount`, `fee`, `releasedAmount`, `status` on-chain.
- **Approve milestone** / **Raise dispute** — buyer-facing writes.

The `credit` (fiat attestation) step is a keeper/oracle action in v1 — it is not exposed
in the browser (it requires 2-of-N attestor EIP-712 signatures), mirroring the trust
model where the ReceiptMirrorAdapter, not the user, credits the escrow.

## Notes

- Amounts are integer kobo on-chain; the UI converts NGN ↔ kobo.
- ABI JSON files in `abi/` are exported from the Foundry build (`forge build` →
  `out/<Contract>.sol/<Contract>.json` → `abi` field).
