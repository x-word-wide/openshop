# OpenShop MCP — bring your own AI

A model-agnostic **Model Context Protocol** server. It embeds **no language model**: the
user connects their own assistant (Claude, ChatGPT, a local model) and it gets deterministic
OpenShop tools for agent discovery and for drafting, validating, preparing, signing and
reading agreements.

**Full guide:** [`docs/AGENT.md`](../../docs/AGENT.md).

## Files

| File | Role |
|---|---|
| `server.mjs` | JSON-RPC handshake + 10 tools; pure/testable `handleRequest` |
| `run.mjs` | stdio entry point (`bin: openshop-mcp`) |
| `http.mjs` | remote HTTP transport (`POST /mcp`, bearer auth) |
| `agent-registry.mjs` | in-memory discovery registry (KYC-nullifier-weighted reputation) |
| `tools.test.mjs` | two-call gate, parse/validate/clauses, single-use + expiry + signUrl |
| `server.test.mjs` | handshake, tool surface, prepare→confirm, read, async resolve |

The agreement core lives in `../chat/tools.mjs`; the sign-link encoder in
`../chat/link.mjs`; handle resolution in `../chat/resolve.mjs`; on-chain reads in
`../chat/chain.mjs`.

## Run

```sh
# Published package (after `npm publish` from services/)
npx -y @openshop/mcp

# From a checkout — local desktop assistant (stdio)
node services/mcp/run.mjs

# Remote connector (HTTP) — a token is required for non-loopback hosts
OPENSHOP_AGENT_TOKEN="$(openssl rand -hex 32)" MCP_HOST=0.0.0.0 MCP_PORT=3011 \
  node services/mcp/http.mjs

# Hosted connector
docker build -f services/Dockerfile -t openshop-mcp services
docker run -p 3011:3011 -e OPENSHOP_AGENT_TOKEN=... openshop-mcp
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
