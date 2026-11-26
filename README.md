# OpenShop

A browser-style commercial hub on **Base**: `@handle` storefronts, programmable
multi-milestone escrow (sales / rentals / swaps), privacy-preserving KYC, NGN checkout
via Anchor, seedless Smart Accounts, and AI-agent discovery — plus Stake
(business-performance markets) and FoodBarn (group food layaway).

> **Status: Phase 0 — plan + tooling only. No production Solidity yet.**
> Single source of truth for the design: `buychat/docs/superpowers/plans/openshop-full-build-plan.md`
> (v2.12). This repo is the implementation home.

## Layout

```
src/
  interfaces/    # contract interfaces (money-core surface, per build plan §4.4)
  layers/        # L0/L1/L2/L3 layer map (see layers/README.md)
test/
  mocks/         # test-only harnesses (NOT production code)
  invariant/     # ported BuyChat escrow invariants (Phase 0 workstream C)
docs/
  DEPENDENCIES.md  # pinned L0/L1 addresses + bytecode evidence
  THREAT-MODEL.md  # per-custom-contract threat models
```

## Security model (build plan §2)

Four layers, never to be confused:

| Layer | Contents | Rule |
|---|---|---|
| L0 | Seaport, Gnosis CTF, UMA OOv3, ERC-4337 EntryPoint, EAS | call via narrow interfaces — **never copy/fork/redeploy** |
| L1 | OpenZeppelin bases (access, tokens, timelock, splitter) | inherit pinned versions |
| L2 | custom logic (MilestoneController, PolicyAdapter, ReceiptMirrorAdapter…) | holds/moves **no** funds — authorisations only |
| L3 | custody (EscrowVault, FoodBarnVault) | funds live here, release only on L2 authorisation |

## Phase 0 checklist

- [ ] L0/L1 addresses bytecode-verified (see `docs/DEPENDENCIES.md`)
- [ ] One threat model per custom v1 contract (see `docs/THREAT-MODEL.md`)
- [ ] BuyChat escrow invariants I1–I7 ported (`test/invariant/`)
- [ ] Counsel + audit sign-off

## Commands

```sh
forge build          # compile
forge test           # run the invariant suite
forge test -vvv      # verbose
```
