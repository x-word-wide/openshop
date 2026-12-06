# OpenShop MCP — bring your own AI

A model-agnostic **Model Context Protocol** server. It embeds **no language model**: the
user connects their own assistant (Claude, ChatGPT, a local model) and it gets deterministic
OpenShop tools for agent discovery and for drafting, validating and preparing agreements.

**Full guide:** [`docs/AGENT.md`](../../docs/AGENT.md).

## Files

| File | Role |
|---|---|
| `server.mjs` | JSON-RPC handshake + 9 tools; pure/testable `handleRequest` |
| `run.mjs` | stdio entry point (Claude Desktop / local agents) |
| `http.mjs` | remote HTTP transport (`POST /mcp`, bearer auth) |
| `agent-registry.mjs` | in-memory discovery registry (KYC-nullifier-weighted reputation) |
| `tools.test.mjs` | two-call gate, parse/validate/clauses, single-use + expiry |
| `server.test.mjs` | handshake, tool surface, prepare→confirm, async resolve |

The agreement core lives in `../chat/tools.mjs`; handle resolution in `../chat/resolve.mjs`.

## Run

```sh
# Local desktop assistant (stdio)
node services/mcp/run.mjs

# Remote connector (HTTP) — a token is required for non-loopback hosts
OPENSHOP_AGENT_TOKEN="$(openssl rand -hex 32)" MCP_HOST=0.0.0.0 MCP_PORT=3011 \
  node services/mcp/http.mjs
```

## Safety

- No model, no model keys, no custody, no transaction sending.
- Money actions use `openshop_prepare_agreement` → human approval →
  `openshop_confirm_agreement` (single-use token, 5-minute TTL).
- The on-chain `PolicyAdapter` + the user's wallet signature are the real gate.
- Amounts are integer kobo decimal strings end to end.

## Tests

```sh
cd services
node mcp/tools.test.mjs
node mcp/server.test.mjs
node mcp/agent-registry.test.mjs
```
