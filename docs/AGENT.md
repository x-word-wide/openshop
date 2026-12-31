# OpenShop — Embedded OpenCode Agent

**Status:** built, counsel/audit-gated for real money (like the rest of the repo).
OpenCode is embedded in-process via `@opencode/sdk` (v2): the host assembles the server
in memory and drives a session. No `opencode serve` child process, no listener, no port,
no network hop. The host sets the model and API keys; the user downloads nothing,
configures no model, approves money steps, and signs with their own wallet.

## 0. Run it

```sh
OPENCODE_MODEL_ID=<model> OPENCODE_PROVIDER_ID=<provider> \
  node services/opencode/run.mjs "Draft a deal: @kemi designs a logo for @tunde for ₦50,000, split 50/50"
```

Prompt via argv or stdin. Requires Node >= 24 (the SDK uses `await using`).

## 1. The idea — brain vs. hands

| Piece | Who owns it | What it does |
|---|---|---|
| **Brain** | Host-configured model | Reasons, asks questions, drafts clauses |
| **Hands** | OpenShop | Deterministic tools parse, validate, prepare and gate the agreement |
| **Gate** | The chain + the user | `PolicyAdapter` caps/expiry/allow-list + the user's own wallet signature |

The model never gets unrestricted account authority. It can *propose* and *prepare*; the
human *confirms* and *signs*. This is the same rule for our first-party cockpit and every
third-party agent (build plan §2 rule 5, §4.9).

## 2. What the agent can do today

The OpenShop plugin (`services/opencode/`) exposes thirty-one tools. All money amounts are **integer kobo**
as decimal strings (₦1 = 100 kobo), never floats.

| Tool | Purpose |
|---|---|
| `openshop_parse_deal` | Free text → draft (handles, amount kobo, milestone split, fee). |
| `openshop_validate_deal` | Check a draft against escrow rules; return errors, warnings, and the funded total. |
| `openshop_draft_clauses` | Deterministic clause templates per deal kind (sale, milestone, rental, swap, task, subscription). |
| `openshop_prepare_agreement` | Validate + build the exact `createAgreement` call. Returns a **single-use confirm token** and a `signUrl`, not a transaction. |
| `openshop_confirm_agreement` | Second call of the **two-call gate**. Requires `confirmed: true`; returns the ready-to-sign request and `signUrl`. |
| `openshop_get_agreement` | Read on-chain state after signing — status, funded amount, fee, released, auto-release. Read-only. |
| `openshop_resolve_handle` | `@handle` → on-chain account address (read-only, via `Resolver.resolve`). |
| `openshop_get_policy` | The deterministic limits the tools enforce (fee ceiling, milestone count, dispute window). |

### Listing, buying and negotiation

| Tool | What it does |
|---|---|
| `openshop_create_listing` | Seller creates a listing: title, kobo price, kind. Price locks once active; one active listing per (seller, title). |
| `openshop_list_listings` / `openshop_get_listing` | Read active listings. |
| `openshop_unlist` | Only the seller can unlist. |
| `openshop_buy_listing` | Buys at the **stored** price — never from the model. Prepare step; then `openshop_confirm_agreement`. |
| `openshop_propose_offer` | Buyer proposes on an active listing, at or below its price. |
| `openshop_counter_offer` | Only the other party counters; counter must change price and stay within the listing price. |
| `openshop_accept_offer` / `openshop_reject_offer` | Only the seller accepts or rejects. Accept prepares at the negotiated price. |
| `openshop_get_offer` | Read an offer. |

### Dispute handling

All dispute tools are money-class (gate requires `confirmed: true`) and return a
sign-ready `EscrowVault` request; the user signs with their own wallet.

| Tool | `EscrowVault` call |
|---|---|
| `openshop_raise_dispute` | `raiseDispute` (reason hashed with keccak256) |
| `openshop_resolve_dispute` | `resolveDispute` (UMA oracle only) |
| `openshop_claim_refund` | `claimRefund` (pull-based) |
| `openshop_release_holdback` | `releaseHoldback` |
| `openshop_cancel_unfunded` | `cancelUnfunded` |
| `openshop_approve_milestone` | `approveMilestone` (buyer or policy agent) |
| `openshop_auto_release` | `autoReleaseAfterWindow` (permissionless keeper) |
| `openshop_raise_post_completion_dispute` | `raisePostCompletionDispute` |
| `openshop_resolve_post_completion_dispute` | `resolvePostCompletionDispute` (ruling 0/1/2) |
| `discover_agents` | Find OpenShop agents by handle substring or capability. |
| `get_agent` | Look up a registered agent. |

### What it cannot do

- **No custody, no keys, no spending.** The server never signs or broadcasts. `confirm`
  returns the request and a `signUrl`; the user's wallet (or an on-chain-scoped session key)
  signs.
- **No invented balances or "paid" claims.** It reads contract/indexer state with
  `openshop_get_agreement`. UI copy must never say "paid" before the on-chain event.
- **No legal advice.** Clause templates are starting points; Nigerian counsel reviews terms
  before mainnet use.
- **No one-call money action.** The confirm gate makes a single tool call insufficient.

## 3. Run the embedded host

```sh
cd services
OPENCODE_MODEL_ID=<model> OPENCODE_PROVIDER_ID=<provider> \
  node opencode/run.mjs "<prompt>"
```

Docker:

```sh
docker build -f services/Dockerfile -t openshop-opencode services
docker run --rm -e OPENCODE_MODEL_ID=<model> -e OPENCODE_PROVIDER_ID=<provider> openshop-opencode "Draft a deal…"
```

The in-app card (Shop → Deals) shows the host command; the mobile app shows it under
Account → OpenCode agent.

## 4. Example — an agreement, end to end

The human says: *"I need @kemi to design a logo for @tunde for ₦50,000, split 50/50."*

1. The assistant calls `openshop_parse_deal` → draft (`amountKobo: "5000000"`,
   `milestones: ["2500000","2500000"]`). It tells the human the parser assigns handles in
   reading order and asks them to confirm who is buyer and who is seller.
2. It calls `openshop_resolve_handle` for `kemi` and `tunde`.
3. It calls `openshop_draft_clauses` (`kind: "milestone"`) and refines the terms with the human.
4. It calls `openshop_validate_deal` → `ok: true`, `feeKobo: "50505"`,
   `fundedAmountKobo: "5050505"` (the fee is on top, mirroring `EscrowVault`).
5. It calls `openshop_prepare_agreement` → `status: "pending_confirmation"` + a token.
   It shows the human the summary: parties, milestones, fee, funded total, dispute window.
6. **Only after the human says yes**, it calls `openshop_confirm_agreement` with
   `{ confirmToken, confirmed: true }` → `status: "ready_to_submit"` + a `signUrl`. The token
   binds the prepared terms: addresses and amounts **cannot change** between prepare and confirm.
7. The human opens `signUrl` (`/deal/new#<payload>`) in the web app or pastes the same link
   into the mobile app (`docs/MOBILE.md`). Both recompute the terms hash from the canonical
   draft, reject a tampered link, show the exact on-chain values, and ask the buyer or seller
   wallet to sign `createAgreement`.
8. After the wallet broadcasts, the assistant calls `openshop_get_agreement` with the
   `agreementId` from the `Created` event. It reports the contract's status — never a guessed
   "paid". Funding is separate and lands through the receipt mirror.

### Signing on mobile

The Expo app is a second verifier, not a second source of truth. It accepts
`openshop://sign#<payload>` deep links or a pasted `https://…/deal/new#…` link and runs the
same checks as the web page (`mobile/src/agreement-link.ts`). The buyer/seller wallet signs
over WalletConnect, then the app reads the agreement from the contract. Balance and activity
are read from the indexer and labelled as a projection. See [`MOBILE.md`](MOBILE.md).

## 5. Contracts and agreements

- **Deal kinds:** sale, milestone, rental, swap, task, subscription. Each gets a matching
  clause set (`openshop_draft_clauses`) plus common clauses: parties, scope, acceptance,
  disputes, refund, confidentiality, IP, termination.
- **Exact money:** milestone amounts must sum exactly to `amountKobo`; the funded total is
  `total + fee`, where `fee = floor(total × feeBps / (10000 − feeBps))` — the same formula
  `EscrowVault.createAgreement` uses.
- **Safety limits:** 1–10 milestones, `disputeWindowDays` 1–365, draft fee ceiling 20%
  (warns above 5%).
- **Not a substitute for counsel:** the clause text is a deterministic starting point. The
  audit + Nigerian counsel gate in [`AUDIT-ENGAGEMENT.md`](AUDIT-ENGAGEMENT.md) still applies.

## 6. What "agents transact" means here

| Action | Who performs it | Moves money? |
|---|---|---|
| Draft, validate, choose clauses | User's AI + OpenShop tools | No |
| Create the agreement on chain | Buyer or seller wallet (via `signUrl`) | No — records terms |
| Fund the agreement | Receipt mirror after a PSP payment lands | Yes, inbound |
| Release, dispute, refund | The parties / oracle, per contract rules | Yes |
| Fully unattended spend | `PolicyAdapter`-scoped session key + account SDK | Yes, capped — **blocked on funded deploy + bundler + audit** |

So an agent can take a deal from conversation to a signed on-chain agreement today, with the
human approving every money-adjacent step. Unattended execution inside on-chain caps is
designed (`src/PolicyAdapter.sol`) but waits on the external account-SDK/bundler and audit.

## 7. Security model

```
Embedded host ──OpenCode──▶  deterministic tools  ──prepare──▶  pending (token)
                                                        │  human approves
                                                        ▼
                                              confirm(confirmed:true)
                                                        │
                                                        ▼
                                       signUrl → /deal/new  (verify hash)
                                                        │
                                                        ▼
                                    user's wallet signs createAgreement
                                                        │
                                                        ▼
                                    on chain ──▶ openshop_get_agreement
```

- **Two-call gate:** `prepare` → human approval → `confirm`. Tokens are single-use, expire
  after 5 minutes, and bind the prepared terms — `confirm` cannot change addresses, amounts
  or milestones after the human approves.
- **Sign link is verified, not trusted:** the page re-derives `termsHash` from the canonical
  draft and refuses a mismatched contract, party, fee, window or milestone.
- **No move without a party wallet:** `createAgreement` requires `msg.sender` to be the buyer
  or seller. The sign page only enables signing when the connected account is a party.
- **On-chain enforcement:** `PolicyAdapter` enforces per-tx/daily caps, expiry, allowed
  contracts, kill switch and recovery freeze. The tool validation is a UX mirror, not the gate.
- **Approval lifecycle:** every prepared agreement emits `requested` → `confirmed` / `rejected` /
  `expired` (at the 5-minute window close). With `NOTIFY_URL` set, the host forwards these to
  `services/notify` (`surface: approval`), which stores them and pushes to registered devices.
  The approval card (web `/deal/new`, mobile `Account > OpenCode agent`) shows a live countdown,
  opens sign-in with a "session expired" notice on expired/incomplete links, and mobile gates
  `createAgreement` behind Face ID / fingerprint.
- **No secrets in the server:** it reads only public chain data; it never holds a private key.
- **Radius of trust:** a token holder can *prepare* drafts, resolve public handles, and read
  agreements. They cannot move funds without the user's wallet signature.

## 8. Configuration reference

| Env | Default | Used by |
|---|---|---|
| `ESCROW_ADDRESS` | Sepolia `0xFb12…3B00` | `prepare`/`confirm` target, `get_agreement` |
| `RESOLVER_ADDRESS` | Sepolia `0xc341…a253` | `openshop_resolve_handle` |
| `RPC_URL` | `https://sepolia.base.org` | handle resolution, `get_agreement` |
| `CHAIN_ID` | `84532` | `get_agreement` client |
| `OPENSHOP_WEB_URL` | `https://openshop.ng` | `signUrl` base |
| `OPENCODE_MODEL_ID` / `OPENCODE_PROVIDER_ID` | `deepseek-v4.1-flash-free` / `opencode` | embedded host model (in-process, Node >= 24). The default is an OpenCode free model — no API key; free models are limited-time, daily-capped, and some train on prompts (see `opencode models`). |
| `OPENCODE_CONFIG` | unset | `services/opencode/run.mjs` config JSON |
| `OPENCODE_DIRECTORY` | cwd | session working directory |
| `MCP_AUDIT_LOG` | `services/mcp/audit.jsonl` | security-gate audit log |
| `NOTIFY_URL` | unset (disabled) | approval events → `POST /api/v1/ingest` on `services/notify` |
| `OPENSHOP_NOTIFY_ADDRESS` | buyer address from the request | wallet that receives approval push notifications |
| `NEXT_PUBLIC_ESCROW` | app default | must match `ESCROW_ADDRESS` or the sign page refuses |

## 9. Tests

```sh
cd services
npm test                     # all service tests
npm run test:mcp             # registry + tools + server
node mcp/tools.test.mjs      # parse/validate/clauses + gate, single-use, expiry, signUrl
node chat/listings.test.mjs  # listing anti-cheat: price lock, duplicates, only-seller unlist
node chat/offers.test.mjs    # negotiation anti-cheat: self-counter, ceiling, expiry
node chat/disputes.test.mjs  # dispute builders: agreementId, seq, ruling
node mcp/server.test.mjs     # 31 tools, prepare→confirm, get_pending/reject, listings, disputes
node notify/server.test.mjs  # push-token registry + approval push delivery on ingest
node opencode/approvals.test.mjs  # approval requested/confirmed/expired → notify ingest
```

## 10. Known limits (honest)

- The text parser is deterministic and simple; **role assignment is a guess**. The model must
  confirm buyer/seller with the human.
- Agreement **lists** still come from the indexer (`services/indexer/`); only single-agreement
  reads are exposed as a tool today.
- The host is a dev dependency of `services/` (Node >= 24); the Docker image pins `node:24-alpine`.
- Real-money use still needs the audit + counsel in [`AUDIT-ENGAGEMENT.md`](AUDIT-ENGAGEMENT.md).
