# OpenShop tools — embedded OpenCode

Deterministic OpenShop tools (agent discovery, drafting, validating, preparing and
reading agreements), exposed as native OpenCode tools by `services/opencode/plugin.mjs`.

The listing, negotiation and dispute state lives in `../chat/listings.mjs`, `../chat/offers.mjs`
and `../chat/disputes.mjs`; anti-cheat rules (price lock, only-seller accept/unlist, self-counter
ban, expiry, price ceiling) are enforced there, not by the model.
The embedded OpenCode host is the brain; this module is the hands.

**Full guide:** [`docs/AGENT.md`](../../docs/AGENT.md).

## Files

| File | Role |
|---|---|
| `server.mjs` | `TOOLS` + `callTool` dispatch (31 tools: 10 core + listing/buy/negotiation/dispute + 2 approval) |
| `agent-registry.mjs` | in-memory discovery registry (KYC-nullifier-weighted reputation) |
| `tools.test.mjs` | two-call gate, parse/validate/clauses, single-use + expiry + signUrl |
| `server.test.mjs` | handshake, tool surface, prepare→confirm, read, async resolve |

The agreement core lives in `../chat/tools.mjs`; the sign-link encoder in
`../chat/link.mjs`; handle resolution in `../chat/resolve.mjs`; on-chain reads in
`../chat/chain.mjs`.

## Run

```sh
# Embedded OpenCode host (Node >= 24). PROMPT via argv or stdin.
OPENCODE_MODEL_ID=… OPENCODE_PROVIDER_ID=… node services/opencode/run.mjs "…"
```

## How a deal becomes a transaction

1. `openshop_parse_deal` → `openshop_validate_deal` → `openshop_draft_clauses`.
2. `openshop_prepare_agreement` → single-use `confirmToken`.
3. Human approves → `openshop_confirm_agreement` (`confirmed: true`) → `signUrl`.
4. The human opens `signUrl` (`/deal/new#…`); the page verifies the terms hash and the
   buyer/seller wallet signs `createAgreement`.
5. `openshop_get_agreement` reads the contract afterwards. Funding is separate (receipt
   mirror), never assumed.

## Safety

- No model, no model keys, no custody, no transaction sending.
- Money actions use `openshop_prepare_agreement` → human approval →
  `openshop_confirm_agreement` (single-use token, 5-minute TTL, terms bound).
- The sign page re-derives the terms hash and refuses a tampered link.
- The on-chain `PolicyAdapter` + the user's wallet signature are the real gate.
- Amounts are integer kobo decimal strings end to end.

## Tests

```sh
cd services
node mcp/tools.test.mjs
node mcp/server.test.mjs
node mcp/agent-registry.test.mjs
```
