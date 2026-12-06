# OpenShop

A browser-style commercial hub on **Base**: `@handle` storefronts, programmable
multi-milestone escrow (sales / rentals / swaps), privacy-preserving KYC, NGN checkout
via Anchor, seedless Smart Accounts, and AI-agent discovery — plus Stake
(business-performance markets) and FoodBarn (group food layaway).

> **Status: on-chain build complete for Phases 0–3 + FoodBarn (reference implementation).**
> Single source of truth for the design: `buychat/docs/superpowers/plans/openshop-full-build-plan.md`
> (v2.13). This repo is the implementation home. Not yet audited or deployed — do not
> put real money in it.

## What's built

| Contract | Role |
|---|---|
| `EscrowVault` | L3 custody — credit funding, fee carve-out, claim-gated milestones, oracle-gated disputes, **post-completion holdback + disputes** |
| `ReceiptMirrorAdapter` | fiat bridge — EIP-712 2-of-N attestation → credit |
| `KYCRegistry` | privacy-preserving identity (tier/country/nullifier) + account link |
| `CountryBadge` | Country EAS badge (§4.8) — verifier-attested EAS badge carrying the account's countryCode |
| `Resolver` | `@handle` ERC-721 registry — resolves to account + nullifier + IPFS storefront contenthash |
| `PolicyAdapter` | agent session-key gate (caps, expiry, kill switch, **allowed-contract allow-list**, **recovery freeze**) |
| `OpenShopAccount` | ERC-4337 Smart Account (eth-infinitism `SimpleAccount` base) — session keys + 24–48h recovery timelock + guardians + **WebAuthn passkey signer** (Daimo P256) |
| `OpenShopAccountFactory` | CREATE2 factory for `OpenShopAccount` |
| `OpenShopPaymaster` | ERC-4337 gas sponsorship (whitelist-gated, treasury-funded, no user fee §4.4) |
| `ReputationStake` | vouch pools per handle — stake, fee-share on settled escrows, slash on lost disputes (one KYC nullifier = one staker) |
| `StakeMarketFactory` | Stake markets (Phase 3) — binary performance markets on Gnosis CTF: prepare/split/redeem/report, KYC cap + subject-YES-only, blind commit-reveal, UMA resolution, creator bond |
| `StakeAMM` | Stake pricing layer — fixed-product (FPMM-style) AMM + taker fee ∝ shares·rate·p·(1−p) |
| `StakeTradePolicy` | Stake secondary-trading policy + redemption backstop (§4.7) — caps-follow-token, subject YES-only ≤5%, final-24h freeze, banned/related blocks |
| `CommissionSplit` (lib) | pure commission split (§4.26) — REVENUE_SHARE from seller, REFERRAL from protocol (expiry) |
| `DealTemplateRegistry` | Deal Engine template registry (§4.27) — guardian-reviewed, timelock-activated templates + condition sets |
| `ConditionGate` (lib) | generic on-chain conditions (timeReached / proofHashMatches / autoReleaseAfterWindow) |
| `Split` (lib) | pure multi-payee/consortium split (basis points, exact conservation) |
| `RentalVault` | rentals deal-kind (§4.23) — apartment/gear bookings: date-overlap guard, fee/deposit split, pickup/return codes, damage reallocation, late fee, address privacy |
| `SwapVault` | swaps deal-kind (§4.24) — two-way barter, equal protection fee, sequential send-with-proof, cancel-before-send, 4 dispute outcomes |
| `TaskVault` | tasks/errands deal-kind (§4.25) — PICK-/DROP- two-code proof, auto-release window, cancel-before-pickup, dispute-after-pickup, service-job proof variants |
| `SubscriptionVault` | subscriptions/retainers deal-kind (§4.11) — N-cycle upfront funding, partial release, single-cycle dispute isolation, cancel/refund paths |
| `JurisdictionEscalationManager` | jurisdiction-matched jury escalation manager (§4.8) — thresholded juror votes on disputed UMA assertions |
| `ProtocolConfig` | timelocked parameters |
| `FoodBarnVault` | L3 custody for food layaway — 90/10 split, food-only, pause-not-credit, **group pot** |
| `SlotTrade` | food slot trading — list/bid/accept/decline/freeze, ₦1,000 flat fee |
| `HubRedemption` | QR + salted-PIN hub redemption (3-strike lock, single-use) |
| `Circle` | contribution circle (Ajo/ROSCA) — no-bid, deterministic longest-waiter rotation |
| `BidCircle` | contribution circle (Ajo/ROSCA) — sealed-bid auction, lowest-discount wins, patience pool |

`web/` is a Next.js + viem + Tailwind client implementing the UI spec
(`docs/superpowers/plans/openshop-ui-design.md`): design tokens (light/dark), Geist
typography, the Shop (Deals/Rentals/Swaps/Tasks), Stake and Food Barn surfaces, sign-in,
agent rail, and the trust-first money UX (money-state flow, release warning, approvals,
commissions, cancellation sheet). See `web/README.md`.

**Tests:** `forge test` — 249 passing (unit + fuzz + handler-based invariant + smart-account/recovery + reputation staking + stake markets + AMM + post-completion disputes + commissions + deal engine + rentals + swaps + tasks + subscriptions + jurors + paymaster + secondary-trading policy).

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

The on-chain work for Phases 0–3 + FoodBarn is complete, and the off-chain surface is
code-complete (IPFS pinning, anomaly/jail detection, Chat agent + tab, MCP wire server,
Anchor + Paystack rails). What remains is gated on external input — none is a code gap:

**External (needs a partner/credential/fund):**
- **Anchor live funding run** — needs the sandbox API key unblocked (IP allowlist / wrong
  key); the rail itself is code-complete and verified.
- **UMA OOv3 live wiring** — `raiseDispute`/`assertMarketOutcome` assert via the OOv3; live
  resolution needs a treasury-funded bond (USDC).
- **Audits + Nigerian counsel** — required before any mainnet deployment (plan §8).
- **EntryPoint v0.8 + CTF + P256-verifier bytecode verification** — `cast code` checks
  against published artifacts before mainnet (§docs/DEPENDENCIES.md).

**Deferred (later phases per the plan, §4.32 / §10):**
- Stake **secondary-trading Seaport Zone wiring + wash-trade detection** — the policy layer
  (`StakeTradePolicy`) is built; the Seaport Zone integration + counsel clearance remain.
- **Other country adapters** (§4.8, e.g. GH/KE rails — `NG_ANCHOR` and `NG_PAYSTACK` are
  code-complete in `services/`).
