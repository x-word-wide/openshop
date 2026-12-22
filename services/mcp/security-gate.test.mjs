// Test-only: agent security gate — deny-by-default, confirm-gate for money ops, audit log.
import assert from 'node:assert';
import {
  createSecurityGate,
  gateTool,
  classifyTool,
  createMemoryAuditLog,
  createFileAuditLog,
  DECISION,
  TOOL_CLASSES,
} from './security-gate.mjs';

// 1. Every classified tool is one of the three classes.
{
  for (const [name, cls] of Object.entries(TOOL_CLASSES)) {
    assert.ok(['read', 'write', 'money'].includes(cls), `${name} has invalid class ${cls}`);
  }
  console.log('✓ all tools classified');
}

// 2. Deny-by-default: unknown tools are refused.
{
  const r = gateTool('openshop_transfer_funds');
  assert.strictEqual(r.decision, DECISION.DENY);
  assert.strictEqual(r.toolClass, null);
  const r2 = gateTool('');
  assert.strictEqual(r2.decision, DECISION.DENY);
  console.log('✓ deny-by-default for unknown tools');
}

// 3. Read tools always allowed.
{
  for (const name of ['discover_agents', 'get_agent', 'openshop_get_policy', 'openshop_get_agreement', 'openshop_resolve_handle']) {
    const r = gateTool(name);
    assert.strictEqual(r.decision, DECISION.ALLOW, `${name} should be allowed`);
    assert.strictEqual(r.toolClass, 'read');
  }
  console.log('✓ read tools allowed');
}

// 4. Write tools allowed (off-chain state only).
{
  for (const name of ['openshop_parse_deal', 'openshop_validate_deal', 'openshop_draft_clauses']) {
    const r = gateTool(name);
    assert.strictEqual(r.decision, DECISION.ALLOW, `${name} should be allowed`);
    assert.strictEqual(r.toolClass, 'write');
  }
  console.log('✓ write tools allowed');
}

// 5. Money tools: prepare allowed (creates pending obligation), confirm requires confirmed:true.
{
  const prep = gateTool('openshop_prepare_agreement');
  assert.strictEqual(prep.decision, DECISION.ALLOW);
  assert.strictEqual(prep.toolClass, 'money');

  const noConfirm = gateTool('openshop_confirm_agreement', { confirmed: false });
  assert.strictEqual(noConfirm.decision, DECISION.CONFIRM_REQUIRED);

  const yesConfirm = gateTool('openshop_confirm_agreement', { confirmed: true });
  assert.strictEqual(yesConfirm.decision, DECISION.ALLOW);

  // confirmed must be exactly true — truthy strings don't count.
  const stringConfirm = gateTool('openshop_confirm_agreement', { confirmed: 'true' });
  assert.strictEqual(stringConfirm.decision, DECISION.CONFIRM_REQUIRED);
  console.log('✓ money tools: prepare allowed, confirm gated');
}

// 6. Audit log records every decision.
{
  const log = createMemoryAuditLog();
  const gate = createSecurityGate({ auditLog: log });

  gate.check('discover_agents', { agent: 'agent-1' });
  gate.check('openshop_confirm_agreement', { confirmed: false, agent: 'agent-1' });
  gate.check('openshop_confirm_agreement', { confirmed: true, agent: 'agent-1' });
  gate.check('unknown_tool', { agent: 'agent-1' });

  const entries = gate.audit();
  assert.strictEqual(entries.length, 4);
  assert.strictEqual(entries[0].decision, DECISION.ALLOW);
  assert.strictEqual(entries[1].decision, DECISION.CONFIRM_REQUIRED);
  assert.strictEqual(entries[2].decision, DECISION.ALLOW);
  assert.strictEqual(entries[3].decision, DECISION.DENY);
  assert.strictEqual(entries[0].agent, 'agent-1');
  assert.ok(entries[0].at, 'audit entries have timestamps');
  console.log('✓ audit log records every decision');
}

// 7. Audit log never contains full args (fingerprint only).
{
  const log = createMemoryAuditLog();
  const gate = createSecurityGate({ auditLog: log });
  gate.check('openshop_prepare_agreement', {
    args: { draft: { buyerAddress: '0x1111111111111111111111111111111111111111', secret: 'hunter2' } },
  });
  const entry = gate.audit()[0];
  const serialized = JSON.stringify(entry);
  assert.ok(!serialized.includes('hunter2'), 'audit log must not contain arg values');
  assert.ok(Array.isArray(entry.argsKeys), 'audit log has arg key fingerprint');
  console.log('✓ audit log fingerprints args, never logs values');
}

// 8. File audit log round-trips.
{
  const path = new URL('./.security-gate-test.jsonl', import.meta.url).pathname;
  const log = createFileAuditLog(path);
  log.append({ type: 'tool_gate', tool: 'discover_agents', decision: 'allow' });
  log.append({ type: 'tool_gate', tool: 'openshop_confirm_agreement', decision: 'deny' });
  const entries = log.readAll();
  assert.strictEqual(entries.length, 2);
  assert.strictEqual(entries[0].tool, 'discover_agents');
  assert.strictEqual(entries[1].decision, 'deny');
  // Cleanup.
  const { unlinkSync, existsSync } = await import('node:fs');
  if (existsSync(path)) unlinkSync(path);
  console.log('✓ file audit log round-trips');
}

// 9. Gate requires an audit sink.
{
  assert.throws(() => createSecurityGate({}), /auditLog/);
  console.log('✓ gate requires audit sink');
}

// 10. classifyTool returns null for unknown tools.
{
  assert.strictEqual(classifyTool('openshop_transfer_funds'), null);
  assert.strictEqual(classifyTool('discover_agents'), 'read');
  console.log('✓ classifyTool correct');
}

console.log('\nAll security-gate tests passed.');
