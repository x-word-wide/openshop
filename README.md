# OpenShop

A browser-style commercial hub on **Base**: `@handle` storefronts, programmable
multi-milestone escrow (sales / rentals / swaps), privacy-preserving KYC, NGN checkout
via Anchor, seedless Smart Accounts, and AI-agent discovery — plus Stake
(business-performance markets) and FoodBarn (group food layaway).

> **Status: v1 Shop on-chain core + web app built (reference implementation).**
> Single source of truth for the design: `buychat/docs/superpowers/plans/openshop-full-build-plan.md`
> (v2.13). This repo is the implementation home. Not yet audited or deployed — do not
> put real money in it.

## What's built

| Contract | Role |
|---|---|
| `EscrowVault` | L3 custody — credit funding, fee carve-out, claim-gated milestones, oracle-gated disputes |
| `ReceiptMirrorAdapter` | fiat bridge — EIP-712 2-of-N attestation → credit |
| `KYCRegistry` | privacy-preserving identity (tier/country/nullifier) + account link |
| `Resolver` | `@handle` ERC-721 registry — resolves to account + nullifier + IPFS storefront contenthash |
| `PolicyAdapter` | agent session-key gate (caps, expiry, kill switch, **allowed-contract allow-list**, **recovery freeze**) |
| `OpenShopAccount` | ERC-4337 Smart Account (eth-infinitism `SimpleAccount` base) — session keys + 24–48h recovery timelock + guardians |
| `OpenShopAccountFactory` | CREATE2 factory for `OpenShopAccount` |
| `ReputationStake` | vouch pools per handle — stake, fee-share on settled escrows, slash on lost disputes (one KYC nullifier = one staker) |
| `StakeMarketFactory` | Stake markets (Phase 3) — binary performance markets on Gnosis CTF: prepare/split/redeem/report, KYC cap + subject-YES-only |
| `ProtocolConfig` | timelocked parameters |
| `FoodBarnVault` | L3 custody for food layaway — 90/10 split, food-only, pause-not-credit, **group pot** |
| `SlotTrade` | food slot trading — list/bid/accept/decline/freeze, ₦1,000 flat fee |
| `HubRedemption` | QR + salted-PIN hub redemption (3-strike lock, single-use) |
| `Circle` | contribution circle (Ajo/ROSCA) — no-bid, deterministic longest-waiter rotation |

`web/` is a Next.js + viem + Tailwind client for the v1 Shop surface (connect, create
deal, deal room, approve/dispute).

**Tests:** `forge test` — 143 passing (unit + fuzz + handler-based invariant + smart-account/recovery + reputation staking + stake markets).

## Layout

```
src/
  interfaces/    # contract interfaces (IEscrowVault, IKYCRegistry, IPolicyAdapter, IOptimisticOracleV3)
  layers/        # L0/L1/L2/L3 layer map (see layers/README.md)
test/
  mocks/         # test-only harnesses (NOT production code)
  invariant/     # ported BuyChat escrow invariants (I1–I7)
web/             # Next.js client (see web/README.md)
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
| L2 | custom logic (PolicyAdapter, ReceiptMirrorAdapter…) | holds/moves **no** funds — authorisations only |
| L3 | custody (EscrowVault) | funds live here, release only on claim-gated transitions |

## Commands

```sh
forge build          # compile
forge test           # run the full suite (49 tests)
cd web && npm install && npm run dev   # web app (set NEXT_PUBLIC_RPC_URL)
```

## Deploy

```sh
PRIVATE_KEY=0x... forge script script/Deploy.s.sol:Deploy --rpc-url base --broadcast
```

## Not yet done (gated)

- **Passkey/WebAuthn signer** — `OpenShopAccount.owner` is currently an ECDSA signer; the
  seedless passkey credential needs a vetted WebAuthn/P-256 module (build plan §3: never
  hand-code WebAuthn verification). A future plug-in to the owner-credential path.
- **EntryPoint v0.8 live deploy** — the factory references the deterministic v0.8 address
  (`0x4337084D…108`); bytecode-verify on the target chain before mainnet (§docs/DEPENDENCIES.md).
- **UMA OOv3 live wiring** — `raiseDispute` asserts via `IOptimisticOracleV3.assertTruth`;
  live resolution needs the real OOv3 + a treasury-funded bond (USDC).
- **Anchor integration** — needs the licensed partner's API credentials.
- **Native Android/iOS apps** — out of v1 scope (plan §4.18).
- **Audits + Nigerian counsel** — required before any mainnet deployment.
