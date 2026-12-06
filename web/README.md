# OpenShop Web

Next.js (App Router) + viem + wagmi/RainbowKit + Tailwind client for OpenShop. Money state
is read from on-chain events — no optimistic money updates (build plan §11).

## Run locally

```sh
# 1. contracts: start a local chain and deploy
cd ..                          # repo root
anvil
PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80 \
  forge script script/Deploy.s.sol:Deploy --rpc-url http://localhost:8545 --broadcast

# 2. web
cd web
NEXT_PUBLIC_RPC_URL=http://localhost:8545 npm run dev
```

Set deployed addresses via `NEXT_PUBLIC_*` (see `lib/contracts.ts`) or `.env.local`.

## Design system

- Tokens (light/dark) are CSS variables in `app/globals.css`, swapped by `[data-theme]`.
  Tailwind maps each token to `rgb(var(--…) / <alpha-value>)` so opacity modifiers work.
- Geist Sans + Geist Mono via `next/font` (layout.tsx).
- Component library in `components/ui/*` (Button, Card, Input, Modal, MoneyValue,
  StatusPill, SegmentedControl, ApprovalModal, ReleaseWarningModal, CancellationSheet,
  CommissionPanel). Money is integer kobo, rendered by `lib/money-format.ts`.

## Surfaces

| Surface | File | Vault |
|---|---|---|
| Shop → Deals | `surfaces/shop/DealsSurface.tsx` | EscrowVault |
| Shop → Rentals | `surfaces/shop/RentalsSurface.tsx` | RentalVault |
| Shop → Swaps | `surfaces/shop/SwapsSurface.tsx` | SwapVault |
| Shop → Tasks | `surfaces/shop/TasksSurface.tsx` | TaskVault |
| Stake | `surfaces/StakeSurface.tsx` | StakeMarketFactory / ReputationStake |
| Food Barn | `surfaces/FoodBarnSurface.tsx` | FoodBarnVault / Circle / SlotTrade |

Shell: `components/shell/AppShell.tsx` (top nav, wallet bar, agent rail, mobile bottom
tab bar). Sign-in: `components/SignInModal.tsx`.

## ABIs

`scripts/export-abis.mjs` copies `out/<Name>.sol/<Name>.json` → `web/abi` + `mobile/abi`
for every `src/*.sol` contract. Run it after `forge build` so clients match the source.

## Verify

```sh
npx tsc --noEmit   # types
npm run build      # production build
```
