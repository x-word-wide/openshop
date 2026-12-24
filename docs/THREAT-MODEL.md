# OpenShop — Threat Models (Phase 0)

One page per custom v1 contract: **assets → surface → threats → mitigations → invariants.**
L2 holds no funds; money threats concentrate in L3 (EscrowVault) and the fiat bridge
(ReceiptMirrorAdapter). Invariant IDs (I1–I7) map to `test/invariant/`.

---

## 1. EscrowVault (L3 custody — the money core)

**Assets:** funded NGN-receipt collateral; protocol fee; multi-party splits.

**Surface:** `createAgreement`, `fund`, `approveMilestone`, `autoReleaseAfterWindow`,
`raiseDispute`, `resolveDispute`, `refund`.

| # | Threat | Mitigation | Invariant |
|---|---|---|---|
| 1 | Double release / concurrent race | claim-gated release: `require(status == FUNDED)` + `version++`; ports BuyChat's `updateMany where status='held'` + `count===0` abort | I1 — second release reverts, no double credit |
| 2 | Fee/amount tamper | locked amounts immutable after funding; `sum(milestones) + fee == funded` checked every mutation | I2 — conservation |
| 3 | Release while disputed | `require(status != DISPUTED)` on every release path | I3 — no release while disputed |
| 4 | Plan drift | `approvedPlanHash` binds the buyer-approved split on activation | I4 — terms immutable after funding |
| 5 | Release+dispute race | every mutation bumps `version`; stale-version claims revert | I5 — optimistic lock |
| 6 | Single winner on resolution | `resolveDispute` claims `(id, version)`; one winner | I6 — single resolution |
| 7 | Replay / idempotency | claim-gated transitions no-op or revert on replay | I7 — never double-pay |
| 8 | Replayed fiat receipt | single-use `receiptNonce`; consumed-nonce set | (ReceiptMirrorAdapter) |
| 9 | On-time leak to Stake | `dueDateHash`/`proofHash` only pre-settlement, never plaintext dates | (blindness, §4.4) |

**Anti-stuck addendum (2026-12-24):** unfunded agreements expire via `unfundedTtl` +
`cancelUnfunded` (gap #1; terminal `CANCELLED`, late credit reverts); buyer-wins refunds are
pull-based through `refundableOf` / `claimRefund` (gap #3; permissionless relay, event pins
the buyer, emitted after `Resolved` so projections see `refund-due` → `refunded`). Remaining:
keeper for auto-release/holdback (#2) and a DISPUTED-resolution deadline (#4) — see GAPS.md §7.

**Residual risks:** UMA DVM capture → mitigated later by KYC one-person-one-vote jurors;
Base sequencer/finality → status page + "no credit until attested".

---

## 2. MilestoneController (L2 — authorisation only)

**Assets:** none (holds/moves no funds). **Threat:** forged/over-authorised release
signals. **Mitigation:** emits `MilestoneApproved` only on valid state + proof hash;
EscrowVault re-checks, never trusts the signal alone.

## 3. ReceiptMirrorAdapter (L2 — fiat bridge)

**Assets:** the on-chain claim against Anchor's segregated NGN. **Threats:** webhook
spoofing, replay, under-collateralisation, single-oracle capture. **Mitigations:**
re-query before credit (never webhook-only), 2-of-3 attestors + challenge, single-use
`receiptNonce`, daily proof-of-reserves pause.

## 4. PolicyAdapter (L2 — agent gate)

**Assets:** none. **Threat:** agent exceeding user policy (caps/expiry/contracts).
**Mitigation:** on-chain enforcement of `spendCapPerTx` / `spendCapDaily` /
`allowedContracts` / `expiresAt` / `revoked`; the SDK `permission.assert` is a UX
mirror, never the gate.

## 5. FoodBarnVault (L3 custody — FoodBarn track)

**Assets:** wallet balances, food-only credits, group pots, slot escrows. **Threats:**
food-only leak to cash, partial-pot dispatch, slot fee theft, paused-card leakage.
**Mitigations:** food-only spendable only via allowlisted box specs; no partial-pot;
T-24h freeze committed on-chain; paused funds segregated from active unit targets.
