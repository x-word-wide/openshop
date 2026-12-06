# OpenShop — Independent Security Audit & Regulatory Counsel Engagement

**Document version:** 1.0
**Date:** 2026-12-06
**Repository:** `https://github.com/x-word-wide/openshop` (public, MIT)

This is the single hand-off document for **two independent security audits** and a
**regulatory counsel review**. It states the scope, the money flows, what is already
tested, the specific questions we need answered, and the expected deliverables. Please
pin the exact git commit hash at engagement start and reference it in your report.

---

## 1. Project overview

OpenShop is a browser-style commercial hub on **Base** for Nigerian users: `@handle`
storefronts, programmable multi-milestone ₦ (naira) escrow across five deal kinds (sales,
rentals, swaps, tasks, subscriptions), privacy-preserving KYC, fiat rails via Anchor,
seedless ERC-4337 smart accounts with passkey/session-key/recovery, AI-agent discovery,
**Stake** (performance markets with blind commit-reveal and Seaport secondary trading), and
**FoodBarn** (group food layaway). Money is tracked on-chain as **integer kobo** (never
floats); the fiat leg is a book-entry claim backed by an Anchor receipt, not a token.

> **Status:** on-chain build is complete; **not yet audited and not yet on mainnet**.
> Do not put real money into it until this engagement closes the Phase-0 exit gate
> (build plan §8).

## 2. Scope — contracts to audit

**26 contracts, 3 libraries, 8 interfaces** under `src/`. Layer tags follow the build plan:
L3 = custody (holds funds), L2 = authorisation/logic (no funds), L0/L1 = imported bases.

| Contract | Layer | Funds | Primary risk |
|---|---|---|---|
| `EscrowVault.sol` | L3 | ✅ kobo balances | money conservation, milestones, disputes, post-completion holdback |
| `FoodBarnVault.sol` | L3 | ✅ kobo balances | 90/10 split, group pot, refund |
| `OpenShopAccount.sol` | L3 | ✅ user funds | passkey/WebAuthn, session keys, recovery timelock |
| `OpenShopPaymaster.sol` | L2 | ✅ ETH gas deposit | whitelist sponsorship, griefing |
| `ReputationStake.sol` | L3 | ✅ stake token | share-price vault, slashing |
| `StakeMarketFactory.sol` | L2 | ✅ collateral in transit | CTF split/redeem, blind commit-reveal, UMA resolution |
| `StakeAMM.sol` | L2 | ✅ LP collateral | constant-product pricing, fee math |
| `RentalVault.sol` | L3 | ✅ kobo balances | date overlap, deposit split |
| `SwapVault.sol` | L3 | ✅ kobo balances | two-way barter state machine |
| `TaskVault.sol` | L3 | ✅ kobo balances | two-code proof, auto-release |
| `SubscriptionVault.sol` | L3 | ✅ kobo balances | cycle tranches, cancel/refund |
| `Circle.sol` | L3 | ✅ kobo balances | ROSCA rotation |
| `BidCircle.sol` | L3 | ✅ kobo balances | sealed-bid ROSCA, patience pool |
| `ReceiptMirrorAdapter.sol` | L2 | ❌ | 2-of-N EIP-712 fiat attestation |
| `KYCRegistry.sol` | L2 | ❌ | nullifier identity |
| `CountryBadge.sol` | L2 | ❌ | EAS attestation |
| `Resolver.sol` | L2 | ❌ | `@handle` ERC-721 + contenthash |
| `PolicyAdapter.sol` | L2 | ❌ | agent session-key caps/allow-list |
| `ProtocolConfig.sol` | L2 | ❌ | timelocked params |
| `OpenShopAccountFactory.sol` | L2 | ❌ | CREATE2 account deploy |
| `StakeTradePolicy.sol` | L2 | ❌ | secondary-trading policy |
| `StakeSecondaryZone.sol` | L2 | ❌ | **NEW** — Seaport 1.6 Zone gate |
| `DealTemplateRegistry.sol` | L2 | ❌ | guardian/timelock templates |
| `SlotTrade.sol` | L2 | ❌ | slot listing/bid |
| `HubRedemption.sol` | L2 | ❌ | QR + PIN redemption |
| `JurisdictionEscalationManager.sol` | L2 | ❌ | jury consensus |

**Libraries** (pure, no state/funds): `CommissionSplit.sol`, `ConditionGate.sol`, `Split.sol`.
**Interfaces** (narrow L0/L2 surfaces): `IEscrowVault`, `IKYCRegistry`, `IPolicyAdapter`,
`IOptimisticOracleV3`, `IConditionalTokens`, `IEAS`, `IReputationStake`, `ISeaportZone`.

**L0 (imported, never modified) — integration audit only:** Seaport 1.6, Gnosis CTF, UMA
OptimisticOracleV3, ERC-4337 EntryPoint v0.8, EAS, OpenZeppelin, Daimo `p256-verifier`.
Pinned addresses and verification procedure: `docs/DEPENDENCIES.md`.

Full invariants, per-contract threat models, and Slither triage are in `docs/AUDIT.md`,
`docs/THREAT-MODEL.md`, and `docs/SLITHER.md` — please read them alongside the code.

## 3. Architecture & money flow (what to trace)

1. **Fund** — user pays Anchor (NGN); `ReceiptMirrorAdapter` re-queries Anchor, then 2-of-N
   attestors EIP-712-sign a `FundsHeld` attestation → `credit()` credits the vault
   (`EscrowVault` / `FoodBarnVault` / deal-kind vaults) as an integer-kobo book entry.
2. **Escrow** — milestones release only on claim-gated transitions; disputes are
   `RESOLVER_ROLE`-gated (wired to UMA OOv3); settlement locks a post-completion holdback.
3. **Deal kinds** — Rental/Swap/Task/Subscription each hold kobo and enforce their own
   state machine (codes, dates, cycles) with exact conservation.
4. **Stake** — CTF mints binary outcome tokens; blind commit-reveal; `StakeAMM` prices;
   `StakeTradePolicy` gates secondary trading; `StakeSecondaryZone` enforces it at Seaport
   fill time.
5. **Accounts** — ERC-4337; owner/passkey/session-key signatures; recovery freezes keys.
6. **Indexer** (`services/indexer/`) — read-only projection; Postgres is a cache, never a
   ledger of record.

## 4. What is already verified (do not re-derive; spot-check instead)

- **`forge test`** — **261 tests, 0 failures** (unit + fuzz + handler-based invariants +
  UMA assertion flow + Seaport Zone). Reproduce: `forge test`.
- **`forge build`** — clean. `cd web && npm run typecheck` and `npm run build` — clean.
- **Live (Base Sepolia)** — ₦→escrow `FUNDED` and a real UMA assertion posted → settled →
  `REFUNDED` (see `docs/DEPLOY.md`).
- **Passkey crypto** — the client `web/lib/passkey.ts` signature encoding matches the
  on-chain test vector in `test/OpenShopAccount.t.sol` exactly.

## 5. For the auditor — focus areas & questions

1. **`EscrowVault` money conservation** — is `fundedAmount == totalMilestone + fee` exact
   under every path (partial release, dispute, refund, post-completion holdback)? Is any
   path a double-pay or a stuck-fund?
2. **`StakeSecondaryZone` (new)** — Seaport 1.6 hook semantics: is the `authorizeOrder`
   (pre-transfer) vs `validateOrder` (post-transfer) split correct? Is the position commit
   (`adjustPosition`) race-free under partial fills and multi-order matching? Are the
   `ZoneParameters`/`SpentItem`/`ReceivedItem`/`ItemType` layouts byte-identical to
   seaport-types v1.6 (a drift silently changes the magic-value selector)? Is the
   `msg.sender == seaport` guard sufficient?
3. **`OpenShopAccount`** — WebAuthn assertion (Daimo `WebAuthn.sol`), the `0x01` signature
   prefix, session-key `allowedContracts` allow-list, and the recovery freeze/timelock.
   Can a stale pre-signed op replay across a recovery epoch?
4. **`ReceiptMirrorAdapter`** — EIP-712 domain/typed-data correctness, attestor key
   management, single-use `receiptNonce`, expiry.
5. **`StakeMarketFactory`** — blind commit-reveal (can a committer front-run a reveal?),
   CTF integration, UMA `assertionResolvedCallback` single-shot, creator-bond slashing.
6. **Cross-contract role wiring** — `RECEIPT_MIRROR_ROLE`, `RESOLVER_ROLE`,
   `RECORDER_ROLE`, `SLASH_ROLE`, `VERIFIER_ROLE`, `JUROR_ROLE`: can any role be
   privilege-escalated or left with a dangerous default?
7. **Upgrade/deployment** — reference is non-upgradeable; confirm no `delegatecall`/self-
   destruct foot-guns and that L3 custody is immutable in practice.
8. **Front-running / griefing** — Agent session-key autopay, AMM, and slot trading.
9. **Tooling** — please run Slither/Mythril/Aderyn and reconcile with `docs/SLITHER.md`.

## 6. For counsel — specific questions

1. **Receipt-Mirror-as-claim** — Anchor holds segregated NGN; the chain records an attested
   claim. Confirm this avoids deposit-taking / e-money licensing (CBN 2026 framework,
   Nigeria). What licence, if any, does OpenShop need to operate the ₦ escrow?
2. **Outcome-token trading (Stake)** — do secondary-market outcome tokens constitute
   securities or betting/gaming under Nigerian law? What clearance is needed before
   enabling the Seaport Zone for real fills?
3. **KYC & privacy** — is the nullifier model (on-chain `tier` + `countryCode`, ZK proof
   off-chain) + EAS country badge compliant with NDPR (Nigeria) for the data collected?
4. **Anchor partnership** — the account/bank details, proof-of-reserves clause (§4.5), and
   the fixed-IP/whitelist arrangement.
5. **GH/KE rails** — the Ghana/Kenya adapter scaffolds (`services/rail/gh.mjs`/`ke.mjs`)
   require a licensed PSP in each jurisdiction; what licences are required there?
6. **Terms & disclaimers** — the honest-language requirements (no "bank", "interest",
   "guaranteed return") for the UI copy.

## 7. Expected deliverables

- **Audit report** — findings with severity (critical/high/medium/low/info), exploit
  scenarios, remediation recommendations, and a re-test confirming fixes. Reference the
  pinned commit hash. Include the Seaport-struct ABI byte-check for §5.2.
- **Counsel memo** — a written opinion answering §6, flagging anything that blocks
  mainnet, and the licence/permit checklist.

## 8. Access & reproduction

```sh
git clone https://github.com/x-word-wide/openshop.git
git submodule update --init --recursive   # openzeppelin-contracts, account-abstraction, p256-verifier
forge build && forge test                  # 261 tests
cd web && npm install && npm run typecheck && npm run build
cd services && node indexer/projection.test.mjs && node rail/adapters.test.mjs && node auth/auth.test.mjs
```

## 9. Contact & logistics

- **Engager:** <name / company> — <email>
- **Commit under review:** <pinned SHA, to be filled at engagement start>
- **Chain:** Base mainnet (8453); testnet evidence on Base Sepolia (84532).
