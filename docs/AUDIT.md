# OpenShop — Audit & Pre-Launch Package (v1)

Audit-ready summary. This is the reference the two commissioned audits (custom code +
integration-with-bases) and Nigerian counsel review should work from. Nothing ships real
money until the Phase-0 exit gate clears (§10 of the build plan).

## 1. Scope — contracts to audit

| Contract | Layer | Lines | Funds? |
|---|---|---|---|
| `src/EscrowVault.sol` | L3 custody | ~360 | ✅ holds kobo balances |
| `src/FoodBarnVault.sol` | L3 custody | ~180 | ✅ holds kobo balances |
| `src/ReceiptMirrorAdapter.sol` | L2 (fiat bridge) | ~130 | ❌ authorisation only |
| `src/KYCRegistry.sol` | L2 identity | ~70 | ❌ |
| `src/CountryBadge.sol` | L2 EAS badge | ~55 | ❌ authorisation only (EAS is the record) |
| `src/Resolver.sol` | L2 handles (ERC-721) | ~90 | ❌ |
| `src/PolicyAdapter.sol` | L2 agent gate | ~130 | ❌ |
| `src/ProtocolConfig.sol` | L2 params | ~40 | ❌ |
| `src/OpenShopAccount.sol` | L3 smart wallet (ERC-4337) | ~210 | ✅ holds user funds (owner/session-key gated) |
| `src/OpenShopAccountFactory.sol` | L2 factory | ~50 | ❌ |
| `src/OpenShopPaymaster.sol` | L2 paymaster (gas) | ~70 | ✅ holds ETH deposit for gas |
| `src/ReputationStake.sol` | L3 vouch pool | ~150 | ✅ holds stake token (fee-share / slashing) |
| `src/StakeMarketFactory.sol` | L2 market (L3 outcome tokens in CTF) | ~250 | ✅ holds collateral (split into CTF outcome tokens) |
| `src/StakeAMM.sol` | L2 pricing (constant-product AMM) | ~130 | ✅ holds LP collateral |
| `src/StakeTradePolicy.sol` | L2 policy (secondary trading) | ~75 | ❌ authorisation only |
| `src/lib/CommissionSplit.sol` | L2 pure split (library) | ~75 | ❌ pure — no state, no funds |
| `src/DealTemplateRegistry.sol` | L2 template registry | ~80 | ❌ declares templates, holds no funds |
| `src/lib/ConditionGate.sol` | L2 pure conditions (library) | ~45 | ❌ pure — no state, no funds |
| `src/RentalVault.sol` | L3 rental custody (book-entry kobo) | ~230 | ✅ holds kobo balances (fee/deposit) |
| `src/SwapVault.sol` | L3 swap custody (book-entry kobo) | ~180 | ✅ holds kobo balances (protection fees) |
| `src/TaskVault.sol` | L3 task custody (book-entry kobo) | ~200 | ✅ holds kobo balances (task fee) |
| `src/SubscriptionVault.sol` | L3 subscription custody (book-entry kobo) | ~190 | ✅ holds kobo balances (cycle tranches) |
| `src/JurisdictionEscalationManager.sol` | L2 jury consensus | ~90 | ❌ authorisation/consensus only |
| `src/BidCircle.sol` | L3 circle custody (book-entry kobo) | ~160 | ✅ holds kobo balances (sealed-bid ROSCA) |

L0 (Seaport/UMA/EntryPoint/EAS) and L1 (OpenZeppelin) are **imported, not modified** —
the integration audit checks only that we call them correctly.

## 2. Core invariants (each has a Foundry test)

**EscrowVault** (ported from BuyChat's audited escrow, `docs/superpowers/audits/2026-10-04-full-audit.md §7`):
- **I1** claim-gated release — `(id, version)`; a second release reverts (BuyChat `count===0`).
- **I2** conservation — `totalMilestone + fee == fundedAmount`, exact, no rounding.
- **I3** no release while `DISPUTED`.
- **I4** terms/plan immutable after funding (`termsHash`, milestone amounts locked).
- **I5** version bump on every mutation (optimistic lock).
- **I6** dispute single winner — `assertionResolvedCallback` claim-gated, consumed after one resolution.
- **I7** idempotency — replaying any mutation no-ops/reverts, never double-pays.
- **Post-completion (§4.30)** — on SETTLED, `holdback = totalMilestone·bps/BPS` is locked
  for `postCompletionWindow`; `releaseHoldback` only after the window and only if no
  dispute is open; `resolvePostCompletionDispute` (oracle) is single-shot — uphold forfeits
  the holdback, malicious sanctions the raiser (blocked from future deals), inconclusive
  releases it. An optional flat dispute bond (`disputeFeeToken`/`postDisputeFee`) is locked
  on raising and refunded (uphold/inconclusive) or forfeited to the treasury (malicious).

**FoodBarnVault**:
- 90/10 split exact (`food = amount*9000/10000`, `fee = amount - food`).
- Global conservation: `totalCredited == totalBalance + totalTreasury + totalPaidOut + totalRefunded`.
- `foodOnly` never withdrawable as cash (refund excludes it).

**ReceiptMirrorAdapter**:
- Single-use `receiptNonce` (consumed-nonce set; replay reverts).
- 2-of-N EIP-712 `FundsHeld` attestation, distinct attestors, expiry enforced.
- `amountKobo == escrow.fundedAmountOf(agreementId)`.

**OpenShopAccount** (§4.1):
- Session-key ops require: valid session-key signature + key bound to the account + every
  call target on the key's `allowedContracts` allow-list (else the owner signature path is used).
- Recovery initiation freezes all session keys (permanent) + pauses approvals + bumps the
  recovery epoch; queued pre-signed ops are invalidated by key-burn + owner rotation.
- `finalizeRecovery` only after the 24–48h timelock; only `owner` or a guardian can
  initiate/cancel; the single-arg `initialize` is blocked (no policy-less account).
- Passkey signer (§4.1): a WebAuthn assertion (0x01-prefixed signature) is verified with
  Daimo's Veridise-audited `WebAuthn`/`P256` libraries (never hand-coded) against the
  stored P-256 key; `requireUserVerification = true`. No passkey set → rejected.

**OpenShopPaymaster** (§4.4):
- Sponsors gas only for UserOps whose `execute` target is whitelisted (never arbitrary
  transfers); non-whitelisted targets return `SIG_VALIDATION_FAILED`. No postOp charge
  (free sponsorship funded by the 7% treasury).

**ReputationStake** (§4.6):
- Share-price vault (`totalAssets`/`totalShares`): `accrueFee` raises the share price
  (pro-rata fee-share), `slash` lowers it (pro-rata loss) and pays the beneficiary.
- Conservation: pool `totalAssets` == contract stake-token balance, exact at every step.
- One KYC nullifier = one stake position (sybil rule); `slash` cannot exceed pool assets.
- EscrowVault hook: on a lost dispute (`buyerWins`), the vault slashes the seller's
  vouch pool to the buyer — best-effort (try/catch), so it can never block resolution.

**StakeMarketFactory** (§4.7):
- Outcome tokens are minted/merged/redeemed by Gnosis CTF only (no hand-written outcome
  math); the factory only holds collateral in transit.
- Binary only (2 outcome slots); KYC-verified takers; per-nullifier position cap;
  subject may take YES only; no positions after `periodEnd`.
- Resolution is `RESOLVER_ROLE`-gated and only after `resolveAfter`; `reportPayouts`
  assigns the full payout to the single winning slot.
- Blind commitment (§4.7 "Blind commitment"): `commit` locks collateral + binds
  `keccak256(marketId, direction, amount, salt, nullifier)`; `reveal` only during
  `[periodEnd, resolveAfter)` and only for the bound direction (a wrong salt/direction
  reverts); unrevealed commitments forfeit to the treasury at resolution.
- UMA resolution (§4.7): `assertMarketOutcome` posts an OOv3 assertion (bond + liveness);
  `assertionResolvedCallback` is the sole resolver — held → claimed outcome, rejected →
  opposite. Direct `resolveMarket` is the reference path when no oracle is wired.
- Creator bond (§4.7): `createMarket` optionally locks a refundable bond (returned on
  clean resolution); `slashBond` (RESOLVER_ROLE, while OPEN) slashes it to a beneficiary
  on detected fraud, and a slashed bond is never double-refunded.

**StakeAMM** (§4.7 "Taker fee ∝ shares × rate × p × (1−p)"):
- Constant-product pricing: `grossShares = amount·(b+s+amount)/(s+amount)`; buying an
  outcome moves its price away from the trader (no free lunch, pool never drained).
- Taker fee `shares·rate·p·(1−p)` accrues to the pool (maker rebates), capped rate ≤ 50%;
  fee is zero at p=0/1 and maximal at p=0.5.

**StakeTradePolicy** (§4.7 secondary trading):
- Caps follow the token: a per-trader position cap rejects a trade that would exceed it.
- The subject may take YES only, and ≤5% of cumulative volume; no trade at/after `periodEnd`
  (final-24h freeze); banned identities cannot trade.
- Redemption backstop: banned or over-cap positions do not settle (`canRedeem`).

**DealTemplateRegistry + ConditionGate** (§4.27):
- Templates declare a condition set and require guardian review (`audited`) before
  timelock-activated `activate`; `deactivate` is instant. The registry holds no funds and
  cannot move funds outside EscrowVault.
- `ConditionGate.evaluate`/`evaluateAll` are pure: `timeReached` (`now ≥ t`),
  `proofHashMatches` (`keccak(proof) == h`), `autoReleaseAfterWindow` (`now ≥ start+duration`).

**RentalVault** (§4.23):
- Date/asset overlap: a new booking reverts if it overlaps an active booking's
  `[startDate, endDate)` on the same asset.
- Deposit is never protocol-feed; `ownerFee = rentalFee − rentalFee·bps/BPS` on pickup,
  deposit held until inspection.
- Conservation (exact, enforced in `inspect`): `ownerFee + ownerDamages +
  renterDepositReturn + protocolFee == rentalFee + deposit`; `ownerDamages ≤ deposit`.
- Pickup/return are gated by hashed `PICK-`/`RTRN-` codes; address privacy is a stored
  `addressHash` (no plaintext); gear carries hashed condition/accessories + insurance.

**SwapVault** (§4.24):
- Both parties accept → fees locked (`totalFees = 2 × protectionFee`); the initiator sends
  first (proof required), then the counterparty; the order is enforced by the state machine.
- Cancel only before any send (full refund); after a send, only a dispute. The four
  outcomes (refund_both/refund_initiator/refund_counterparty/platform_keeps) conserve
  exactly: `feesKept + initiatorRefund + counterpartyRefund == totalFees`.

**TaskVault** (§4.25):
- Two-code proof: `pickup` requires the `PICK-` code, `complete` requires the `DROP-`
  code + a non-zero proof (optionally matching `requiredProofHash`), so a handler who
  collected but never reached the dropoff cannot close.
- Auto-release only after the poster's confirm window lapses; cancel only before pickup
  (full refund); dispute only after pickup. Conservation: `handlerFeeReleased +
  posterRefund <= fee`.

**SubscriptionVault** (§4.11):
- Funded for N cycles upfront (`amountPerCycle × cycleCount + protocolFee`); each cycle
  `PENDING → FULFILLED → RELEASED`, with auto-release after its window.
- Single-cycle dispute isolation: `raiseCycleDispute` freezes only that cycle's tranche
  (the subscription stays `FUNDED` so other cycles continue).
- Conservation at every state: `releasedAmount + (lockedAmount | refunded) + feeKept ==
  fundedAmount`; buyer cancel refunds unused cycles (fee kept), seller cancel refunds
  everything not yet released (fee included).

**JurisdictionEscalationManager** (§4.8):
- `assertionDisputedCallback` (OOV3_ROLE only) records a dispute; thresholded juror votes
  (`JUROR_ROLE`, one vote per juror) resolve it; majority `yesVotes > noVotes` sets the
  jury outcome. Post-resolution votes revert. Holds/moves no funds.

**BidCircle** (§4.12 sealed-bid ROSCA):
- Eligible members (not-yet-taken, contributed) commit `keccak256(discount, salt)` and
  reveal; lowest discount wins, the discount accumulates into `patiencePool`. Past
  recipients cannot bid; a discount ≥ the pot reverts.
- No-bid fallback assigns the pot at par to the longest waiter (deterministic, permissionless).
- Conservation: `totalCredited == totalPaidOut + collected + patiencePool`.

## 3. Threat model (summary — full in `docs/THREAT-MODEL.md`)

1. Double-release race → I1/I5. 2. Fee tamper → I2. 3. Release-while-disputed → I3.
4. Replayed fiat receipt → single-use nonce. 5. Agent over-spend → PolicyAdapter caps +
kill switch. 6. Unverified party → KYC gate in `createAgreement`. 7. Admin-discretion
refund → `resolveDispute` gated to `umaOracle` only. 8. Food-only leak → allowlist +
refund path excludes `foodOnly`.

## 4. Test coverage (evidence)

```
forge test — 249 tests, 0 failed (27 suites)
  - unit (EscrowVault, FoodBarnVault, CoreContracts, EndToEnd, OpenShopAccount, ReputationStake, ReputationIntegration, StakeMarketFactory, StakeAMM, CommissionSplit, DealTemplateRegistry, RentalVault, SwapVault, TaskVault, SubscriptionVault, JurisdictionEscalationManager)
  - fuzz (conservation, fee carve-out)
  - handler-based invariants (EscrowVault + FoodBarnVault, 4k random calls, 0 reverts)
  - UMA assertion flow (assertTruth → assertionResolvedCallback, via mock OOv3)
```

Off-chain (real Anchor sandbox): wallet provisioning (customer/KYC/NUBAN), EIP-712
`FundsHeld` digest matches contract exactly, `attestAndCredit` → escrow FUNDED, HMAC-SHA1
webhook verification (tampered body rejected).

## 5. Deployment model

- Config via `ProtocolConfig` (timelocked in production — reference grants OPERATOR_ROLE).
- L2 logic via guarded UUPS (reference is non-upgradeable for audit clarity).
- L3 custody immutable; voluntary migration for any change.
- Emergency: no drain key; `resolveDispute` requires the oracle; `credit` requires the
  ReceiptMirrorAdapter.

## 6. Known assumptions / open items for counsel

1. **Receipt Mirror is a claim, not a deposit** — Anchor holds segregated NGN; the chain
   records an attested claim. Counsel must confirm this avoids deposit-taking rules.
2. **KYC via nullifier** — only `tier` + `countryCode` on-chain; ZK proof off-chain.
3. **UMA DVM as v1 arbiter** — live deployment needs the treasury to fund the USDC
   assertion bond (`disputeCurrency`/`disputeBond`, currently `0`).
4. **Anchor proof-of-reserves** — requires Anchor to sign a daily statement (§4.5); a
   contract term to secure, with fallback (weekly reconciliation + receipt cap).
5. **Fee rates** — Shop 100 bps carve-out (seller-paid), FoodBarn 90/10, ₦1,000 slot
   fee; all in §4.31 of the build plan.

## 7. Deploy (one command, when funded)

```sh
PRIVATE_KEY=<funded-account> forge script script/Deploy.s.sol:Deploy \
  --rpc-url https://sepolia.base.org --broadcast --verify
```

Then set the emitted addresses in `web/lib/contracts.ts` (via `NEXT_PUBLIC_*`) or
`.env.local`, and set `NEXT_PUBLIC_CHAIN_ID=84532`.
