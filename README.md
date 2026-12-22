# OpenShop

A browser-style commercial hub on **Base**: `@handle` storefronts, programmable
multi-milestone escrow (sales / rentals / swaps), privacy-preserving KYC, NGN checkout
via Anchor, seedless Smart Accounts, and AI-agent discovery — plus Stake
(business-performance markets) and FoodBarn (group food layaway).

> **Status: on-chain build complete for Phases 0–3 + FoodBarn (reference implementation).**
> Single source of truth for the design: the OpenShop full build plan (v2.13), maintained
> in the sibling `buychat` repo at `docs/superpowers/plans/openshop-full-build-plan.md`.
> This repo is the implementation home. **Not yet audited or deployed — do not put real
> money in it.** See [`docs/GAPS.md`](docs/GAPS.md) for the current gap audit.

**Open source under the [MIT License](LICENSE).** Contributions are welcome — see
[CONTRIBUTING.md](CONTRIBUTING.md) and the audit/counsel hand-off in
[docs/AUDIT-ENGAGEMENT.md](docs/AUDIT-ENGAGEMENT.md).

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
| `StakeSecondaryZone` | Seaport 1.6 Zone enforcing §4.7 at fill time (reference implementation — counsel + audit gated) |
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

`web/` is a Next.js + viem + Tailwind client implementing the UI spec (maintained in the
sibling `buychat` repo at `docs/superpowers/plans/openshop-ui-design.md`): design tokens (light/dark), Geist
typography, the Shop (Deals/Rentals/Swaps/Tasks), Stake and Food Barn surfaces, sign-in,
agent rail, and the trust-first money UX (money-state flow, release warning, approvals,
commissions, cancellation sheet). See `web/README.md`.

**Tests:** `forge test` — 284 passing (unit + fuzz + handler-based invariant + smart-account/recovery + reputation staking + stake markets + AMM + post-completion disputes + commissions + deal engine + rentals + swaps + tasks + subscriptions + jurors + paymaster + secondary-trading policy + Seaport Zone).

## Layout

```
src/
  interfaces/    # contract interfaces (IEscrowVault, IKYCRegistry, IPolicyAdapter, IOptimisticOracleV3)
  layers/        # L0/L1/L2/L3 layer map (see layers/README.md)
test/
  mocks/         # test-only harnesses (NOT production code)
  invariant/     # ported BuyChat escrow invariants (I1–I7)
web/             # Next.js client (see web/README.md)
mobile/          # Expo app — AI sign links, indexer balance, WalletConnect signing
docs/
  DEPENDENCIES.md    # pinned L0/L1 addresses + bytecode evidence
  THREAT-MODEL.md    # per-custom-contract threat models
  AUDIT-ENGAGEMENT.md # auditor + counsel hand-off brief
  AUDIT.md           # audit-ready scope summary
  AGENT.md           # bring-your-own-AI (MCP) guide
  MOBILE.md          # mobile AI + indexer + wallet guide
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
./scripts/dev.sh        # one-command local stack: anvil + deploy + indexer/mcp/auth/admin/kyc/notify + web (:3000)
                        # logs in /tmp/openshop-dev; stop services with `kill $(cat /tmp/openshop-dev/*.pid)`
forge build          # compile
forge test           # run the full suite (284 tests)
cd web && npm install && npm run dev   # web app (set NEXT_PUBLIC_RPC_URL)
```

Local-chain notes: a fresh anvil has no EntryPoint v0.8 at the canonical address, so
`dev.sh` deploys it first (`script/DeployEntryPoint.s.sol`) and passes `ENTRY_POINT=` to the
main deploy. Anvil restarts shift deterministic addresses — `scripts/sync-local-addresses.mjs`
re-syncs `web/.env.local`, `services/indexer/surfaces.mjs` and `mobile/src/contracts.ts` from
the broadcast after every deploy. Mobile defaults to Base Sepolia in git; `dev.sh` repoints it
at anvil via `mobile/.env.local` (`EXPO_PUBLIC_CHAIN_ID/RPC_URL`) — comment those out to go back.

Off-chain service tests:

```sh
cd services && node indexer/projection.test.mjs
cd services && node rail/adapters.test.mjs
cd services && node auth/auth.test.mjs
cd services && node auth/http.test.mjs
cd services && node admin/http.test.mjs
cd services && node kyc/http.test.mjs
cd services && node ipfs/contenthash.test.mjs
cd services && node paystack/webhook.test.mjs
cd services && node anomaly/anomaly-detector.test.mjs
cd services && node mcp/agent-registry.test.mjs
cd services && node mcp/tools.test.mjs && node mcp/server.test.mjs
cd services && node chat/agent.test.mjs && node chat/chain.test.mjs
# or all of them:
cd services && npm test
```

Mobile:

```sh
cd mobile && npx tsc --noEmit && npm run check
```

## AI agent (bring your own model)

OpenShop ships **no model**. A user connects their own assistant — Claude, ChatGPT, a local
model, or a custom agent — over the **Model Context Protocol**. The assistant is the brain;
OpenShop's deterministic tools are the hands and guardrails.

```sh
# Published package (after the one-time npm publish from services/)
npx -y @openshop/mcp

# Local desktop assistant (Claude Desktop / local models)
node services/mcp/run.mjs

# Remote connector (Claude.ai / ChatGPT / custom agents) — bearer token required off-loopback
OPENSHOP_AGENT_TOKEN="$(openssl rand -hex 32)" MCP_HOST=0.0.0.0 node services/mcp/http.mjs

# Hosted connector
docker build -f services/Dockerfile -t openshop-mcp services
```

The agent can parse a deal, draft clause templates, validate kobo amounts, and **prepare** an
agreement. Money actions use a **two-call confirm gate** (`prepare` → human approval →
`confirm` with a single-use token). `confirm` returns a verified `signUrl`; the page at
`/deal/new` re-derives the terms hash and the buyer/seller wallet signs `createAgreement`. The
server never holds keys or sends transactions; `openshop_get_agreement` reads the contract
afterwards. The on-chain `PolicyAdapter` plus the user's wallet signature are the real gate.
Full guide and copy-paste client config: [`docs/AGENT.md`](docs/AGENT.md).

## Mobile app

The Expo app in `mobile/` is the handset path for the same flow. It ships no model either:

1. **Your AI** — the app shows your MCP endpoint and accepts the sign link your assistant
   returns (paste, `openshop://sign#…`, or a hosted universal link).
2. **Verify** — the app re-derives the terms hash and checks the escrow, parties, fee, window
   and milestone amounts before it will build a transaction.
3. **Sign** — the buyer or seller wallet signs `createAgreement` over WalletConnect. Funding
   is separate (receipt mirror), so nothing claims "paid" early.
4. **Read** — balance and activity come from the indexer; agreement state comes from chain.

```sh
cd mobile
npx tsc --noEmit
npm run check          # sign-link parity against services/chat/tools.mjs
npx expo run:ios       # WalletConnect needs a development build, not Expo Go
```

Config via `mobile/.env.example` (`EXPO_PUBLIC_INDEXER_URL`, `EXPO_PUBLIC_MCP_URL`,
`EXPO_PUBLIC_WEB_URL`). Full guide: [`docs/MOBILE.md`](docs/MOBILE.md).

## Open source & contributing

OpenShop is released under the **MIT License**. The full history, contracts, web client and
off-chain services are public so others can review, audit, and build on the work.

- **Contributing:** read [CONTRIBUTING.md](CONTRIBUTING.md) first — money is integer kobo,
  never floats; never label anything "paid" before the on-chain event; L0 dependencies stay
  untouched.
- **Security:** please report vulnerabilities privately, not in a public issue.
- **Audit & counsel:** the engagement brief for independent auditors and Nigerian counsel is
  [docs/AUDIT-ENGAGEMENT.md](docs/AUDIT-ENGAGEMENT.md). Audits + counsel are the hard gate
  before any mainnet deployment.
- **Dependencies:** pinned L0/L1 addresses and bytecode-verification procedure live in
  [docs/DEPENDENCIES.md](docs/DEPENDENCIES.md).

## Deploy

```sh
PRIVATE_KEY=0x... forge script script/Deploy.s.sol:Deploy --rpc-url base --broadcast
```

## Not yet done (gated)

The on-chain work for Phases 0–3 + FoodBarn is complete, and the off-chain surface is
code-complete. The remaining work is **scaffolded but gated on external input** — none of
the gated items is a pure code gap:

**Code-complete, awaiting a credential/sign-off to run:**
- **Deploy script** — `script/Deploy.s.sol` deploys all 25 contracts (deal-kind vaults,
  Stake, StakeSecondaryZone, CountryBadge, JurisdictionEscalationManager,
  DealTemplateRegistry, StakeTradePolicy). Run with `PRIVATE_KEY=…` on a funded account;
  `COUNTRY_BADGE_SCHEMA_UID` is required for the EAS badge.
- **Indexer** — `services/indexer/` scans all surfaces, attributes escrow parties via
  calldata decoding, projects NGN + locked balances, and has a Postgres schema (`schema.sql`).
  Needs a live chain + Anchor webhooks to populate.
- **Browse/storefront + image pipeline** — `web/components/surfaces/shop/BrowseSurface.tsx`
  + `web/lib/catalog.ts`/`image.ts`/`storefront.ts`. Renders from a seed catalog; needs the
  product catalog + image pipeline (IPFS endpoint) to go live.
- **Passkey + social auth** — `web/lib/passkey.ts` (Daimo-format WebAuthn signer, matched to
  the on-chain test vector) + `services/auth/` (OAuth PKCE, Telegram HMAC, OTP). Needs OAuth
  client IDs + the account SDK/bundler to submit UserOperations.
- **GH/KE rail adapters** — `services/rail/gh.mjs`/`ke.mjs` (provider-agnostic scaffolds).
  Need a licensed PSP + credentials per jurisdiction.
- **BYO-AI agent (MCP)** — `services/mcp/` exposes 10 deterministic tools (parse/validate/
  clause-draft/prepare/confirm/read + discovery) over stdio and HTTP; no model is embedded.
  `confirm` returns a verified `signUrl` that the buyer/seller wallet signs on `/deal/new`, and
  `openshop_get_agreement` reads the result on chain. The user's own Claude/ChatGPT/local
  agent connects with the config in `docs/AGENT.md`. Agreement *lists* still come from the
  indexer, and contract help remains counsel-gated. The `@openshop/mcp` npm publish and hosted
  connector are release steps (need the npm org + a host).
- **Anchor fixed-IP tunnel** — documented in `services/anchor/README.md` (sandbox IP
  allowlist via `ANCHOR_PROXY` SOCKS dispatcher).

**External only (no code substitutes):**
- **Audits + Nigerian counsel** — required before any mainnet deployment (plan §8). The
  hand-off brief is [`docs/AUDIT-ENGAGEMENT.md`](docs/AUDIT-ENGAGEMENT.md).
- **UMA OOv3 live wiring** — live resolution needs a treasury-funded bond (USDC).
- **EntryPoint v0.8 + CTF + P256-verifier + EAS bytecode verification** — `cast code` checks
  against published artifacts before mainnet (`docs/DEPENDENCIES.md`).
- **Anchor live funding run** — needs the sandbox API key unblocked (IP allowlist).

**Deferred (later phases, §4.32 / §10):**
- Stake **secondary-trading Seaport Zone** — the Zone contract (`StakeSecondaryZone`) is built
  as a reference implementation (Seaport 1.6 `ZoneInterface`, policy gate at fill time,
  position commit). It remains gated on **counsel clearance + audit** before mainnet, plus
  wash-trade detection at the indexer level (§4.7).
