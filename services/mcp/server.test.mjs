// Test-only: MCP JSON-RPC server — handshake, tool surface, and the two-call agreement gate.
import assert from 'node:assert';
import { handleRequest, TOOLS } from './server.mjs';
import { registerAgent, clear } from './agent-registry.mjs';
import { AgreementSession } from '../chat/tools.mjs';

clear();
registerAgent({ handle: 'kemi_designs', account: '0x1111111111111111111111111111111111111111', kycNullifier: 'n1', kycTier: 2, capabilities: ['design', 'logo'] });

const session = new AgreementSession();
const deps = {
  session,
  resolveHandle: async (h) => ({ handle: String(h).replace(/^@/, ''), account: '0x1111111111111111111111111111111111111111', found: true }),
  getAgreement: async (id) => ({
    agreementId: id,
    status: 'NONE',
    statusCode: 0,
    statusLabel: 'Awaiting funding',
    fundedAmountKobo: '5050505',
  }),
};

// 1. initialize handshake
const init = handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, deps);
assert.strictEqual(init.result.serverInfo.name, 'openshop-agent');
assert.strictEqual(typeof init.result.capabilities.tools, 'object');
assert.ok(init.result.instructions.includes('confirm gate'));

// 2. tools/list — discovery + agreement tools
const list = handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, deps);
const names = list.result.tools.map((t) => t.name);
for (const n of ['discover_agents', 'get_agent', 'openshop_parse_deal', 'openshop_validate_deal',
  'openshop_draft_clauses', 'openshop_prepare_agreement', 'openshop_confirm_agreement',
  'openshop_get_agreement', 'openshop_resolve_handle', 'openshop_get_policy']) {
  assert.ok(names.includes(n), `missing tool ${n}`);
}
assert.strictEqual(list.result.tools.length, TOOLS.length);

// 3. discovery still works
const disc = handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'discover_agents', arguments: { query: 'design' } } }, deps);
assert.strictEqual(JSON.parse(disc.result.content[0].text)[0].handle, 'kemi_designs');
const get = handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_agent', arguments: { handle: 'kemi_designs' } } }, deps);
assert.strictEqual(JSON.parse(get.result.content[0].text).account, '0x1111111111111111111111111111111111111111');

// 4. parse → prepare (token) → confirm must be truthful
const parse = handleRequest({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'openshop_parse_deal', arguments: { text: 'Design a logo for @tunde for ₦50,000, split 50/50' } } }, deps);
const draft = JSON.parse(parse.result.content[0].text);
assert.strictEqual(draft.amountKobo, '5000000');

const prep = handleRequest({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'openshop_prepare_agreement', arguments: { draft: { ...draft, buyerHandle: 'kemi', sellerHandle: 'tunde' }, addresses: { buyerAddress: '0x1111111111111111111111111111111111111111', sellerAddress: '0x2222222222222222222222222222222222222222' } } } }, deps);
const prepared = JSON.parse(prep.result.content[0].text);
assert.strictEqual(prepared.status, 'pending_confirmation');
assert.ok(prepared.confirmToken);

const refused = handleRequest({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'openshop_confirm_agreement', arguments: { confirmToken: prepared.confirmToken, confirmed: false } } }, deps);
assert.strictEqual(refused.result.isError, true);
assert.strictEqual(JSON.parse(refused.result.content[0].text).code, 'confirmation_required');

const confirmed = handleRequest({ jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'openshop_confirm_agreement', arguments: { confirmToken: prepared.confirmToken, confirmed: true } } }, deps);
const ready = JSON.parse(confirmed.result.content[0].text);
assert.strictEqual(ready.status, 'ready_to_submit');
assert.ok(ready.signUrl.includes('/deal/new#'));
assert.ok(ready.appSignUrl.startsWith('openshop://sign#'));

// 5. on-chain read tool (injected — no network)
const agreement = await handleRequest({ jsonrpc: '2.0', id: 13, method: 'tools/call', params: { name: 'openshop_get_agreement', arguments: { agreementId: '0x' + 'ab'.repeat(32) } } }, deps);
const state = JSON.parse(agreement.result.content[0].text);
assert.strictEqual(state.status, 'NONE');
assert.strictEqual(state.fundedAmountKobo, '5050505');

// 6. async handle resolution
const resolved = await handleRequest({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'openshop_resolve_handle', arguments: { handle: '@kemi_designs' } } }, deps);
assert.strictEqual(JSON.parse(resolved.result.content[0].text).handle, 'kemi_designs');

// 6. error paths
const unknown = handleRequest({ jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'nope' } }, deps);
assert.strictEqual(unknown.error.code, -32601);
const bad = handleRequest({ jsonrpc: '2.0', id: 11, method: 'bogus' }, deps);
assert.strictEqual(bad.error.code, -32601);
const invalid = handleRequest({ jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'openshop_validate_deal', arguments: { draft: { buyerHandle: 'a', sellerHandle: 'a', amountKobo: '1', milestones: ['1'] } } } }, deps);
assert.strictEqual(JSON.parse(invalid.result.content[0].text).ok, false);

// 7. Security gate integration (BuyChat 3.0 plan P1 §4): when a gate is injected,
//    unknown tools are denied and unconfirmed money ops are refused.
{
  const { createSecurityGate, createMemoryAuditLog } = await import('./security-gate.mjs');
  const auditLog = createMemoryAuditLog();
  const gatedDeps = { ...deps, gate: createSecurityGate({ auditLog }) };

  // Read tool still allowed through the gate.
  const read = handleRequest({ jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name: 'discover_agents', arguments: { query: 'design' } } }, gatedDeps);
  assert.strictEqual(read.result.isError, false);

  // Money op without confirmation is refused by the gate (confirm_required).
  const draft = { buyerHandle: 'kemi', sellerHandle: 'tunde', kind: 'milestone', amountKobo: '5000000', milestones: ['2500000', '2500000'] };
  const prep = handleRequest({ jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'openshop_prepare_agreement', arguments: { draft, addresses: { buyerAddress: '0x1111111111111111111111111111111111111111', sellerAddress: '0x2222222222222222222222222222222222222222' } } } }, gatedDeps);
  assert.strictEqual(prep.result.isError, false, 'prepare should pass the gate');
  const prepared = JSON.parse(prep.result.content[0].text);

  const refused = handleRequest({ jsonrpc: '2.0', id: 22, method: 'tools/call', params: { name: 'openshop_confirm_agreement', arguments: { confirmToken: prepared.confirmToken, confirmed: false } } }, gatedDeps);
  assert.strictEqual(refused.result.isError, true, 'unconfirmed money op must be refused');
  assert.strictEqual(JSON.parse(refused.result.content[0].text).code, 'confirm_required');

  // Confirmed money op passes the gate.
  const confirmed = handleRequest({ jsonrpc: '2.0', id: 23, method: 'tools/call', params: { name: 'openshop_confirm_agreement', arguments: { confirmToken: prepared.confirmToken, confirmed: true } } }, gatedDeps);
  assert.strictEqual(confirmed.result.isError, false, 'confirmed money op must pass the gate');

  // Audit log recorded the decisions.
  const entries = auditLog.readAll();
  assert.ok(entries.some((e) => e.decision === 'confirm_required'), 'audit log records the refusal');
  assert.ok(entries.some((e) => e.decision === 'allow'), 'audit log records the allow');
}

console.log('mcp server: OK (initialize / tools / parse→prepare→confirm gate / resolve / errors / security gate)');
