# OpenShop — Bring Your Own AI (BYO-AI) Agent

**Status:** built, model-agnostic, and counsel/audit-gated for real money (like the rest of
the repo). This document explains how a user connects **their own** AI assistant — Claude,
ChatGPT, a local model, or a custom agent — and what it can and cannot do.

> **OpenShop embeds no model.** There is no OpenAI/Anthropic/model SDK dependency, no API
> key for a model provider, and no server-side "AI" that spends money. The assistant is the
> user's. OpenShop provides deterministic tools over the **Model Context Protocol (MCP)**.

## 0. Connect in one line

After the package is published (see §3C):

```sh
npx -y @openshop/mcp
```

That starts the stdio server on the user's machine. Point Claude Desktop, Cursor, or any MCP
client at it and the `openshop_*` tools appear. Hosted connectors use the HTTP transport
(§3B). The package embeds no model and holds no keys.

## 1. The idea — brain vs. hands

| Piece | Who owns it | What it does |
|---|---|---|
| **Brain** | The user | Claude / ChatGPT / local model / custom agent reasons, asks questions, drafts clauses |
| **Hands** | OpenShop | Deterministic MCP tools parse, validate, prepare and gate the agreement |
| **Gate** | The chain + the user | `PolicyAdapter` caps/expiry/allow-list + the user's own wallet signature |

The model never gets unrestricted account authority. It can *propose* and *prepare*; the
human *confirms* and *signs*. This is the same rule for our first-party cockpit and every
third-party agent (build plan §2 rule 5, §4.9).

## 2. What the agent can do today

The MCP server (`services/mcp/`) exposes ten tools. All money amounts are **integer kobo**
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

## 3. Connect it

### A. Local desktop assistant (Claude Desktop, local models)

The stdio server reads newline-delimited JSON-RPC on stdin/stdout and holds no keys.

```json
{
  "mcpServers": {
    "openshop": {
      "command": "npx",
      "args": ["-y", "@openshop/mcp"],
      "env": {
        "ESCROW_ADDRESS": "0xFb128C555925B39D12C6119283103A4777bb3B00",
        "RESOLVER_ADDRESS": "0xc341c46B707008c63cF5990eef5Cd0704923a253",
        "RPC_URL": "https://sepolia.base.org",
        "OPENSHOP_WEB_URL": "https://openshop.ng"
      }
    }
  }
}
```

To run from a checkout instead, replace `npx`/`@openshop/mcp` with `node` and the absolute
path to `services/mcp/run.mjs`.

Restart the client; `openshop_*` tools appear in its tool list.

### B. Remote connector (Claude.ai custom connector, ChatGPT connectors/MCP, custom agents)

Run the HTTP transport. **Set a bearer token** — the server refuses to bind publicly without
one.

```sh
OPENSHOP_AGENT_TOKEN="$(openssl rand -hex 32)" \
  MCP_HOST=0.0.0.0 MCP_PORT=3011 \
  node services/mcp/http.mjs
```

Or build and run the hosted connector:

```sh
docker build -f services/Dockerfile -t openshop-mcp services
docker run -p 3011:3011 -e OPENSHOP_AGENT_TOKEN=... openshop-mcp
```

Point the client at `https://<your-host>/mcp` with:

```json
{
  "mcpServers": {
    "openshop": {
      "url": "https://<your-host>/mcp",
      "headers": { "Authorization": "Bearer <OPENSHOP_AGENT_TOKEN>" }
    }
  }
}
```

The endpoint speaks JSON-RPC 2.0 over `POST /mcp` (single or batch requests) and exposes
`GET /healthz`. Clients that require SSE should use a provider that supports JSON responses;
the server returns `application/json`. Terminate TLS at your ingress.

> The in-app **Connect your own AI** card (Shop → Deals) shows the same snippets.

### C. Publish the package (one-time release step)

`services/` is the publishable `@openshop/mcp` package (`bin: openshop-mcp`,
`openshop-mcp-http`). Publishing needs the `@openshop` npm org and an `npm login`; it is an
external release step, not something the app does at runtime.

```sh
cd services
npm publish        # runs the full test suite first (prepublishOnly)
```

Verify locally without publishing: `npm pack --dry-run` (the tarball includes `mcp/` and
`chat/` only).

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
User's AI  ──MCP──▶  deterministic tools  ──prepare──▶  pending (token)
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
  contracts, kill switch and recovery freeze. The MCP validation is a UX mirror, not the gate.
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
| `OPENSHOP_AGENT_TOKEN` | unset | HTTP bearer auth (required for non-loopback) |
| `MCP_HOST` / `MCP_PORT` | `127.0.0.1` / `3011` | HTTP transport |
| `NEXT_PUBLIC_MCP_URL` | `http://localhost:3011/mcp` | in-app connect card |
| `NEXT_PUBLIC_ESCROW` | app default | must match `ESCROW_ADDRESS` or the sign page refuses |

## 9. Tests

```sh
cd services
npm test                     # all service tests
npm run test:mcp             # registry + tools + server
node mcp/tools.test.mjs      # parse/validate/clauses + gate, single-use, expiry, signUrl
node mcp/server.test.mjs     # MCP handshake, 10 tools, prepare→confirm, read, resolve
```

## 10. Known limits (honest)

- The text parser is deterministic and simple; **role assignment is a guess**. The model must
  confirm buyer/seller with the human. Better parsing (dates, currency, clause-specific
  facts) is a straightforward extension.
- Agreement **lists** still come from the indexer (`services/indexer/`); only single-agreement
  reads are exposed as a tool today.
- Remote MCP support varies by assistant/plan; the generic URL + bearer-token shape works for
  clients that implement streamable HTTP MCP. Some plans only allow local/desktop connectors.
- The `@openshop/mcp` npm publish and the hosted connector are release/deployment steps. They
  need the npm org/token and a host — they are not claimed as live here.
- Real-money use still needs the audit + counsel in [`AUDIT-ENGAGEMENT.md`](AUDIT-ENGAGEMENT.md).
