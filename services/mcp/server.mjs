// OpenShop BYO-AI MCP server (build plan §4.9/§4.28).
//
// A model-agnostic Model Context Protocol server. It embeds NO language model: the user
// brings their own (Claude, ChatGPT, a local model, or a custom agent) and connects it
// here. The server exposes deterministic tools for agent discovery and for drafting,
// validating and *preparing* agreements — with a single-use human-confirm gate before any
// money action. It never holds keys and never sends a transaction.
//
// Pure/testable `handleRequest` implements the MCP handshake + tool surface. Transports
// live in `runStdioServer` (local) and `http.mjs` (remote connectors).

import { discover, getAgent } from './agent-registry.mjs';
import {
  AgreementSession,
  defaultSession,
  parseDealDraft,
  validateDraft,
  draftClauses,
  ToolError,
  DEAL_KINDS,
  BPS,
  MAX_MILESTONES,
  MAX_FEE_BPS,
  DEFAULT_FEE_BPS,
  DEFAULT_DISPUTE_WINDOW_DAYS,
} from '../chat/tools.mjs';
import { resolveHandle as defaultResolveHandle } from '../chat/resolve.mjs';
import { readAgreement as defaultReadAgreement } from '../chat/chain.mjs';

const SERVER_INFO = { name: 'openshop-agent', version: '0.3.0' };

const TOOLS = [
  {
    name: 'discover_agents',
    description: 'Discover OpenShop agents by handle substring or capability.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Handle substring or capability to match' } },
    },
  },
  {
    name: 'get_agent',
    description: 'Get an OpenShop agent by @handle.',
    inputSchema: { type: 'object', properties: { handle: { type: 'string' } }, required: ['handle'] },
  },
  {
    name: 'openshop_parse_deal',
    description:
      'Parse a free-text deal description into a draft (handles, amount in kobo, milestones, fee). Role assignment is a guess — confirm buyer/seller with the human.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'e.g. "I need @kemi to design a logo for @tunde for ₦50,000, split 50/50"' },
        defaultFeeBps: { type: 'integer', description: `Fee in basis points if not stated (default ${DEFAULT_FEE_BPS})` },
      },
      required: ['text'],
    },
  },
  {
    name: 'openshop_validate_deal',
    description:
      'Validate a draft against OpenShop escrow rules (handles, exact kobo milestone sum, fee bounds, dispute window). Returns errors, warnings and the funded total.',
    inputSchema: {
      type: 'object',
      properties: { draft: { type: 'object', description: 'A draft from openshop_parse_deal or the model' } },
      required: ['draft'],
    },
  },
  {
    name: 'openshop_draft_clauses',
    description:
      'Return deterministic clause templates for a deal kind (sale, milestone, rental, swap, task, subscription). Starting points for contracts/agreements, not legal advice.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: DEAL_KINDS },
        facts: { type: 'object', description: 'Optional facts to attach (parties, dates, deliverables)' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'openshop_prepare_agreement',
    description:
      'Validate a draft and prepare the exact createAgreement call. Returns a single-use confirmToken — NOT a transaction. Show the summary to the human, then call openshop_confirm_agreement.',
    inputSchema: {
      type: 'object',
      properties: {
        draft: { type: 'object' },
        addresses: {
          type: 'object',
          properties: { buyerAddress: { type: 'string' }, sellerAddress: { type: 'string' } },
          description: 'Resolve @handles with openshop_resolve_handle if not already known',
        },
        preparedBy: { type: 'string', description: 'Handle of the agent preparing the agreement' },
      },
      required: ['draft'],
    },
  },
  {
    name: 'openshop_confirm_agreement',
    description:
      'Second call of the two-call gate. Requires the confirmToken AND confirmed:true after the human approves. The prepared terms are immutable — the token binds them. Returns the ready-to-sign request and a signUrl for the user\'s own wallet.',
    inputSchema: {
      type: 'object',
      properties: {
        confirmToken: { type: 'string' },
        confirmed: { type: 'boolean', description: 'Must be true; set only after explicit human approval' },
      },
      required: ['confirmToken', 'confirmed'],
    },
  },
  {
    name: 'openshop_get_agreement',
    description:
      'Read an agreement\'s on-chain state (status, funded amount, fee, released amount, auto-release). Read-only. Use it after a wallet signs to report what actually happened — never guess a payment.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string', description: '0x-prefixed 32-byte agreement id from the Created event' },
      },
      required: ['agreementId'],
    },
  },
  {
    name: 'openshop_resolve_handle',
    description: 'Resolve an OpenShop @handle to its on-chain account address (read-only).',
    inputSchema: { type: 'object', properties: { handle: { type: 'string' } }, required: ['handle'] },
  },
  {
    name: 'openshop_get_policy',
    description:
      'Read the deterministic agreement limits and money rules the tools enforce (kobo integers, fee ceiling, milestone count, dispute window).',
    inputSchema: { type: 'object', properties: {} },
  },
];

function policySummary() {
  return {
    money: 'Integer kobo only (₦1 = 100 kobo); amounts are decimal strings over JSON.',
    fee: { defaultBps: DEFAULT_FEE_BPS, draftCeilingBps: MAX_FEE_BPS, hardCapBps: Number(BPS) },
    milestones: { max: MAX_MILESTONES, sumRule: 'milestones must sum exactly to amountKobo' },
    disputeWindowDays: { default: DEFAULT_DISPUTE_WINDOW_DAYS, min: 1, max: 365 },
    onChainGate:
      'src/PolicyAdapter.sol enforces session-key caps, expiry, allowed contracts, kill switch and recovery freeze. These tools are a UX mirror.',
    confirmGate:
      'Money actions need openshop_prepare_agreement then openshop_confirm_agreement with a single-use token and confirmed:true. The server never signs or sends.',
  };
}

function jsonSafe(value) {
  return JSON.parse(
    JSON.stringify(value, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
  );
}

function ok(id, result) {
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: JSON.stringify(jsonSafe(result)) }], isError: false },
  };
}

function fail(id, error) {
  const payload =
    error instanceof ToolError
      ? error.toJSON()
      : { code: 'internal', message: error?.message ?? 'tool failed' };
  return {
    jsonrpc: '2.0',
    id,
    result: { content: [{ type: 'text', text: JSON.stringify(payload) }], isError: true },
  };
}

function callTool(name, args = {}, deps) {
  switch (name) {
    case 'discover_agents':
      return discover(args.query ?? '');
    case 'get_agent':
      return getAgent(args.handle);
    case 'openshop_parse_deal':
      return parseDealDraft({ text: args.text, defaultFeeBps: args.defaultFeeBps });
    case 'openshop_validate_deal':
      return validateDraft(args.draft ?? args);
    case 'openshop_draft_clauses':
      return draftClauses({ kind: args.kind, facts: args.facts });
    case 'openshop_prepare_agreement':
      return deps.session.prepare({
        draft: args.draft ?? args,
        addresses: args.addresses ?? {},
        preparedBy: args.preparedBy ?? null,
      });
    case 'openshop_confirm_agreement':
      return deps.session.confirm(args.confirmToken, { confirmed: args.confirmed });
    case 'openshop_get_agreement':
      return Promise.resolve(deps.getAgreement(args.agreementId));
    case 'openshop_resolve_handle':
      return Promise.resolve(deps.resolveHandle(args.handle));
    case 'openshop_get_policy':
      return policySummary();
    default:
      throw new ToolError('unknown_tool', `Unknown tool: ${name}`, { tool: name });
  }
}

/// Handle a single JSON-RPC 2.0 request. Returns an object for sync tools and a Promise
/// for async tools (e.g. handle resolution). Notifications return undefined.
export function handleRequest(req, deps = {}) {
  const id = req?.id;
  const merged = {
    session: deps.session ?? defaultSession,
    resolveHandle: deps.resolveHandle ?? defaultResolveHandle,
    getAgreement: deps.getAgreement ?? ((id) => defaultReadAgreement(id)),
    gate: deps.gate ?? null, // optional security gate (see security-gate.mjs)
  };
  switch (req?.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
          instructions:
            'OpenShop agreement tools. Draft and validate first; money actions require a two-call ' +
            'confirm gate and the user always signs with their own wallet. After confirm, give the ' +
            'human the signUrl to open the app. Never invent balances or claim a payment succeeded — ' +
            'use openshop_get_agreement / indexer state.',
        },
      };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    case 'tools/call': {
      const { name, arguments: args } = req.params ?? {};
      if (!TOOLS.some((t) => t.name === name)) {
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } };
      }
      // Security gate (BuyChat 3.0 plan P1 §4): deny-by-default + confirm-gate for money
      // ops + audit log. Optional — when no gate is injected the server behaves as before.
      if (merged.gate) {
        const decision = merged.gate.check(name, {
          confirmed: args?.confirmed === true,
          agent: args?.agent ?? null,
          args: args ?? {},
        });
        if (decision.decision === 'deny') {
          return fail(id, new ToolError('tool_denied', decision.reason, { tool: name }));
        }
        if (decision.decision === 'confirm_required') {
          return fail(id, new ToolError('confirm_required', decision.reason, { tool: name }));
        }
      }
      try {
        const result = callTool(name, args ?? {}, merged);
        if (result && typeof result.then === 'function') {
          return result.then((r) => ok(id, r)).catch((e) => fail(id, e));
        }
        return ok(id, result);
      } catch (e) {
        return fail(id, e);
      }
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req?.method}` } };
  }
}

/// stdio transport: newline-delimited JSON-RPC on stdin/stdout (Claude Desktop, local agents).
export function runStdioServer(options = {}) {
  const deps = {
    session: options.session ?? new AgreementSession(),
    resolveHandle: options.resolveHandle ?? defaultResolveHandle,
    getAgreement: options.getAgreement ?? ((id) => defaultReadAgreement(id)),
    gate: options.gate ?? null, // optional security gate (see security-gate.mjs)
  };
  process.stdin.setEncoding('utf8');
  let buf = '';
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let req;
      try {
        req = JSON.parse(line);
      } catch {
        continue;
      }
      Promise.resolve(handleRequest(req, deps)).then((res) => {
        if (res) process.stdout.write(JSON.stringify(res) + '\n');
      });
    }
  });
}

export { TOOLS, policySummary };
export default { handleRequest, runStdioServer };
