// Test-only: agent-discovery registry + KYC-nullifier-weighted reputation.
import assert from 'node:assert';
import { registerAgent, getAgent, discover, reputation, recordVolume, clear } from './agent-registry.mjs';

clear();

registerAgent({ handle: 'kemi_designs', account: '0xA', kycNullifier: 'n1', kycTier: 2, capabilities: ['design', 'logo'] });
registerAgent({ handle: 'tunde_dev', account: '0xB', kycNullifier: 'n2', kycTier: 0, capabilities: ['web', 'solidity'] });

// 1. get by handle
assert.strictEqual(getAgent('kemi_designs').account, '0xA');
assert.strictEqual(getAgent('missing'), null);

// 2. discover by handle substring + capability
assert.strictEqual(discover('kemi').length, 1);
assert.deepStrictEqual(discover('solidity').map((a) => a.handle), ['tunde_dev']);
assert.strictEqual(discover().length, 2); // empty query -> all

// 3. KYC-nullifier-weighted reputation: volume × tier, zero for unverified
recordVolume('kemi_designs', 10_000_000); // ₦100k escrow
assert.strictEqual(reputation('kemi_designs'), 20_000_000); // 10_000_000 × 2
assert.strictEqual(reputation('tunde_dev'), 0); // kycTier 0 -> 0

console.log('agent registry: OK (register/get/discover + KYC-nullifier-weighted reputation)');
