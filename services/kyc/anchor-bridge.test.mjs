// Test-only: Anchor → KYCRegistry bridge — BVN extraction, nullifier derivation,
// tier mapping, verdict processing, webhook handler. No network, no deployed registry.
import assert from 'node:assert';
import { keccak256, encodePacked } from 'viem';
import { deriveBvnNullifier, extractBvn, mapAnchorTier, processKycVerdict, makeKycWebhookHandler } from './anchor-bridge.mjs';

// --------------------------------------------------------------------------- helpers

/// Fake Anchor client: returns a customer object with configurable verification status + BVN.
function fakeAnchorClient({ status = 'approved', bvn = '12345678901', level = 'TIER_2' } = {}) {
  return {
    async getCustomer(customerId) {
      return {
        data: {
          id: customerId,
          attributes: {
            verification: {
              status,
              level,
              level2: { bvn },
            },
          },
        },
      };
    },
  };
}

/// Fake chain adapter: records every call, stores KYC records in memory.
function fakeChain() {
  const calls = [];
  const records = new Map(); // nullifier -> { tier, countryCode }
  const links = new Map(); // account -> nullifier
  let txCount = 0;
  return {
    calls,
    records,
    links,
    async setKyc({ nullifier, tier, countryCode }) {
      calls.push({ name: 'setKyc', args: [nullifier, tier, countryCode] });
      records.set(nullifier, { tier, countryCode });
      txCount += 1;
      return { txHash: `0x${String(txCount).padStart(64, '0')}`, status: 'success' };
    },
    async linkAccount({ account, nullifier }) {
      calls.push({ name: 'linkAccount', args: [account, nullifier] });
      links.set(account, nullifier);
      txCount += 1;
      return { txHash: `0x${String(txCount).padStart(64, '0')}`, status: 'success' };
    },
  };
}

// --------------------------------------------------------------------------- 1. nullifier derivation

// BVN → nullifier (keccak256("bvn:" + bvn))
const bvn = '12345678901';
const nullifier = deriveBvnNullifier(bvn);
assert.ok(/^0x[0-9a-fA-F]{64}$/.test(nullifier), 'nullifier must be bytes32');
assert.strictEqual(nullifier, keccak256(encodePacked(['string'], [`bvn:${bvn}`])));

// Invalid BVN → throws
assert.throws(() => deriveBvnNullifier('123'), /invalid BVN/);
assert.throws(() => deriveBvnNullifier('123456789012'), /invalid BVN/); // 12 digits
assert.throws(() => deriveBvnNullifier('abcdefghijk'), /invalid BVN/); // non-numeric
assert.throws(() => deriveBvnNullifier(null), /invalid BVN/);

// Same BVN → same nullifier (deterministic)
assert.strictEqual(deriveBvnNullifier(bvn), deriveBvnNullifier(bvn));

// Different BVN → different nullifier
assert.notStrictEqual(deriveBvnNullifier('12345678901'), deriveBvnNullifier('98765432109'));

console.log('✓ nullifier derivation');

// --------------------------------------------------------------------------- 2. BVN extraction

// Nested path: data.attributes.verification.level2.bvn
const customer1 = {
  data: {
    attributes: {
      verification: {
        level2: { bvn: '12345678901' },
      },
    },
  },
};
assert.strictEqual(extractBvn(customer1), '12345678901');

// Fallback: data.attributes.bvn
const customer2 = {
  data: {
    attributes: {
      bvn: '98765432109',
    },
  },
};
assert.strictEqual(extractBvn(customer2), '98765432109');

// Fallback: data.attributes.verification.bvn
const customer3 = {
  data: {
    attributes: {
      verification: {
        bvn: '55555555555',
      },
    },
  },
};
assert.strictEqual(extractBvn(customer3), '55555555555');

// No BVN → null
assert.strictEqual(extractBvn({ data: { attributes: {} } }), null);
assert.strictEqual(extractBvn(null), null);
assert.strictEqual(extractBvn({}), null);

console.log('✓ BVN extraction');

// --------------------------------------------------------------------------- 3. tier mapping

assert.strictEqual(mapAnchorTier('TIER_2'), 2);
assert.strictEqual(mapAnchorTier('TIER_3'), 3);
assert.strictEqual(mapAnchorTier('TIER_1'), 1);
assert.strictEqual(mapAnchorTier('unknown'), 1);
assert.strictEqual(mapAnchorTier(null), 1);

console.log('✓ tier mapping');

// --------------------------------------------------------------------------- 4. processKycVerdict — approved

{
  const customerId = 'anc_ind_cst_123';
  const account = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
  const anchorClient = fakeAnchorClient({ status: 'approved', bvn: '12345678901' });
  const chain = fakeChain();

  const result = await processKycVerdict({ customerId, account, anchorClient, chain });

  assert.strictEqual(result.skipped, false);
  assert.strictEqual(result.customerId, customerId);
  assert.strictEqual(result.tier, 2);
  assert.strictEqual(result.countryCode, 'NG');
  assert.strictEqual(result.account, account);
  assert.ok(result.nullifier);
  assert.ok(result.setKyc);
  assert.ok(result.linkAccount);

  // Verify chain calls
  assert.strictEqual(chain.calls.length, 2);
  assert.strictEqual(chain.calls[0].name, 'setKyc');
  assert.strictEqual(chain.calls[1].name, 'linkAccount');
  assert.strictEqual(chain.records.size, 1);
  assert.strictEqual(chain.links.size, 1);
  assert.strictEqual(chain.links.get(account), result.nullifier);

  console.log('✓ processKycVerdict — approved + linked');
}

// --------------------------------------------------------------------------- 5. processKycVerdict — approved, no account

{
  const customerId = 'anc_ind_cst_456';
  const anchorClient = fakeAnchorClient({ status: 'approved', bvn: '98765432109' });
  const chain = fakeChain();

  const result = await processKycVerdict({ customerId, anchorClient, chain });

  assert.strictEqual(result.skipped, false);
  assert.strictEqual(result.account, null);
  assert.strictEqual(result.linkAccount, null);
  assert.strictEqual(chain.calls.length, 1); // only setKyc, no linkAccount
  assert.strictEqual(chain.records.size, 1);
  assert.strictEqual(chain.links.size, 0);

  console.log('✓ processKycVerdict — approved, no account');
}

// --------------------------------------------------------------------------- 6. processKycVerdict — not approved

{
  const customerId = 'anc_ind_cst_789';
  const anchorClient = fakeAnchorClient({ status: 'pending' });
  const chain = fakeChain();

  const result = await processKycVerdict({ customerId, anchorClient, chain });

  assert.strictEqual(result.skipped, true);
  assert.ok(result.reason.includes('pending'));
  assert.strictEqual(chain.calls.length, 0);

  console.log('✓ processKycVerdict — not approved');
}

// --------------------------------------------------------------------------- 7. processKycVerdict — no BVN

{
  const customerId = 'anc_ind_cst_999';
  const anchorClient = {
    async getCustomer() {
      return {
        data: {
          attributes: {
            verification: { status: 'approved' }, // no BVN
          },
        },
      };
    },
  };
  const chain = fakeChain();

  const result = await processKycVerdict({ customerId, anchorClient, chain });

  assert.strictEqual(result.skipped, true);
  assert.ok(result.reason.includes('no BVN'));
  assert.strictEqual(chain.calls.length, 0);

  console.log('✓ processKycVerdict — no BVN');
}

// --------------------------------------------------------------------------- 8. processKycVerdict — custom country

{
  const customerId = 'anc_ind_cst_gh';
  const anchorClient = fakeAnchorClient({ status: 'approved', bvn: '11111111111' });
  const chain = fakeChain();

  const result = await processKycVerdict({ customerId, anchorClient, chain, countryCode: 'GH' });

  assert.strictEqual(result.countryCode, 'GH');
  assert.strictEqual(chain.calls[0].args[2], '0x4748'); // "GH" in hex

  console.log('✓ processKycVerdict — custom country');
}

// --------------------------------------------------------------------------- 9. webhook handler — approved

{
  const customerId = 'anc_ind_cst_webhook';
  const account = '0x1111111111111111111111111111111111111111';
  const anchorClient = fakeAnchorClient({ status: 'approved', bvn: '22222222222' });
  const chain = fakeChain();
  let resultLog = null;

  const handler = makeKycWebhookHandler({
    anchorClient,
    chain,
    account,
    onResult: (r) => { resultLog = r; },
  });

  const event = {
    status: 'approved',
    payload: {
      data: {
        attributes: { customerId },
      },
    },
  };

  const result = await handler(event);

  assert.strictEqual(result.skipped, false);
  assert.strictEqual(resultLog.skipped, false);
  assert.strictEqual(chain.calls.length, 2);

  console.log('✓ webhook handler — approved');
}

// --------------------------------------------------------------------------- 10. webhook handler — rejected

{
  const anchorClient = fakeAnchorClient();
  const chain = fakeChain();
  let resultLog = null;

  const handler = makeKycWebhookHandler({
    anchorClient,
    chain,
    onResult: (r) => { resultLog = r; },
  });

  const event = {
    status: 'rejected',
    payload: { data: { attributes: { customerId: 'anc_ind_cst_rejected' } } },
  };

  const result = await handler(event);

  assert.strictEqual(result.skipped, true);
  assert.ok(result.reason.includes('rejected'));
  assert.strictEqual(resultLog.skipped, true);
  assert.strictEqual(chain.calls.length, 0);

  console.log('✓ webhook handler — rejected');
}

// --------------------------------------------------------------------------- 11. webhook handler — error handling

{
  const anchorClient = {
    async getCustomer() {
      throw new Error('Anchor API error');
    },
  };
  const chain = fakeChain();
  let resultLog = null;

  const handler = makeKycWebhookHandler({
    anchorClient,
    chain,
    onResult: (r) => { resultLog = r; },
  });

  const event = {
    status: 'approved',
    payload: { data: { attributes: { customerId: 'anc_ind_cst_error' } } },
  };

  const result = await handler(event);

  assert.strictEqual(result.skipped, true);
  assert.ok(result.error.includes('Anchor API error'));
  assert.strictEqual(resultLog.skipped, true);
  assert.strictEqual(chain.calls.length, 0);

  console.log('✓ webhook handler — error handling');
}

console.log('\n✅ all anchor-bridge tests passed');
