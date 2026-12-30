// Test-only: tool dispatch (TOOLS + callTool) and the two-call agreement gate.
// The OpenCode plugin enforces the security gate before each call — see
// opencode/plugin.test.mjs for the embedded-host registration.
import assert from 'node:assert';
import { callTool, TOOLS } from './server.mjs';
import { registerAgent, clear } from './agent-registry.mjs';
import { AgreementSession } from '../chat/tools.mjs';

clear();
registerAgent({ handle: 'kemi_designs', account: '0x1111111111111111111111111111111111111111', kycNullifier: 'n1', kycTier: 2, capabilities: ['design', 'logo'] });

const deps = {
  session: new AgreementSession(),
  resolveHandle: async (h) => ({ handle: String(h).replace(/^@/, ''), account: '0x1111111111111111111111111111111111111111', found: true }),
  getAgreement: async (id) => ({ agreementId: id, status: 'NONE', statusCode: 0, statusLabel: 'Awaiting funding', fundedAmountKobo: '5050505' }),
};

assert.strictEqual(TOOLS.length, 10);
for (const n of ['discover_agents', 'get_agent', 'openshop_parse_deal', 'openshop_validate_deal',
  'openshop_draft_clauses', 'openshop_prepare_agreement', 'openshop_confirm_agreement',
  'openshop_get_agreement', 'openshop_resolve_handle', 'openshop_get_policy']) {
  assert.ok(TOOLS.some((t) => t.name === n), `missing tool ${n}`);
}

assert.strictEqual((await callTool('discover_agents', { query: 'design' }, deps))[0].handle, 'kemi_designs');
assert.strictEqual((await callTool('get_agent', { handle: 'kemi_designs' }, deps)).account, '0x1111111111111111111111111111111111111111');

const draft = callTool('openshop_parse_deal', { text: 'Design a logo for @tunde for ₦50,000, split 50/50' }, deps);
assert.strictEqual(draft.amountKobo, '5000000');

const prepared = callTool('openshop_prepare_agreement', { draft: { ...draft, buyerHandle: 'kemi', sellerHandle: 'tunde' }, addresses: { buyerAddress: '0x1111111111111111111111111111111111111111', sellerAddress: '0x2222222222222222222222222222222222222222' } }, deps);
assert.strictEqual(prepared.status, 'pending_confirmation');
assert.ok(prepared.confirmToken);

assert.throws(() => callTool('openshop_confirm_agreement', { confirmToken: prepared.confirmToken, confirmed: false }, deps), (e) => e.code === 'confirmation_required');
const ready = callTool('openshop_confirm_agreement', { confirmToken: prepared.confirmToken, confirmed: true }, deps);
assert.strictEqual(ready.status, 'ready_to_submit');
assert.ok(ready.signUrl.includes('/deal/new#'));
assert.ok(ready.appSignUrl.startsWith('openshop://sign#'));

const state = await callTool('openshop_get_agreement', { agreementId: '0x' + 'ab'.repeat(32) }, deps);
assert.strictEqual(state.status, 'NONE');
assert.strictEqual(state.fundedAmountKobo, '5050505');

const resolved = await callTool('openshop_resolve_handle', { handle: '@kemi_designs' }, deps);
assert.strictEqual(resolved.handle, 'kemi_designs');

assert.throws(() => callTool('nope', {}, deps), (e) => e.code === 'unknown_tool');
assert.strictEqual(callTool('openshop_validate_deal', { draft: { buyerHandle: 'a', sellerHandle: 'a', amountKobo: '1', milestones: ['1'] } }, deps).ok, false);

// Security gate unit: deny-by-default + confirm gate for money ops.
{
  const { createSecurityGate, createMemoryAuditLog } = await import('./security-gate.mjs');
  const auditLog = createMemoryAuditLog();
  const gate = createSecurityGate({ auditLog });
  assert.strictEqual(gate.check('discover_agents', { confirmed: false, args: {} }).decision, 'allow');
  assert.strictEqual(gate.check('openshop_confirm_agreement', { confirmed: false, args: {} }).decision, 'confirm_required');
  assert.strictEqual(gate.check('openshop_confirm_agreement', { confirmed: true, args: {} }).decision, 'allow');
  assert.strictEqual(gate.check('bogus_tool', { confirmed: true, args: {} }).decision, 'deny');
  assert.ok(auditLog.readAll().some((e) => e.decision === 'confirm_required'));
}

console.log('mcp dispatch: OK (TOOLS / callTool / parse→prepare→confirm gate / security gate)');
