// Tests for the read-only agreement reader. An injected client keeps it offline.
import assert from 'node:assert';
import { readAgreement, statusLabel, statusCodeName } from './chain.mjs';
import { ToolError } from './tools.mjs';

const ID = '0x' + 'ab'.repeat(32);

const values = {
  statusOf: 1,
  fundedAmountOf: 5_050_505n,
  feeOf: 50_505n,
  releasedAmountOf: 2_500_000n,
  totalMilestoneOf: 5_000_000n,
  autoReleaseAtOf: 1_800_000_000n,
};

const client = {
  async readContract({ functionName }) {
    return values[functionName];
  },
};

const state = await readAgreement(ID, { client, escrow: '0x1111111111111111111111111111111111111111' });
assert.strictEqual(state.status, 'FUNDED');
assert.strictEqual(state.statusCode, 1);
assert.strictEqual(state.statusLabel, 'Escrow held');
assert.strictEqual(state.fundedAmountKobo, '5050505');
assert.strictEqual(state.releasedAmountKobo, '2500000');
assert.strictEqual(state.autoReleaseAtEpoch, 1_800_000_000);
assert.strictEqual(state.autoReleaseAt, new Date(1_800_000_000 * 1000).toISOString());
assert.ok(state.note.length > 0);

// status mapping
assert.strictEqual(statusLabel(0), 'Awaiting funding');
assert.strictEqual(statusLabel(4), 'Refunded');
assert.strictEqual(statusLabel(99), 'Unknown');
assert.strictEqual(statusCodeName(2), 'DISPUTED');

// invalid ids are rejected before any RPC
await assert.rejects(
  () => readAgreement('0x1234', { client }),
  (e) => e instanceof ToolError && e.code === 'invalid_agreement_id',
);

console.log('chat chain: OK (status mapping + exact kobo reads + invalid id)');
