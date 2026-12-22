// Test-only: KYC mapping store — register, lookup, remove, TTL expiry.
import assert from 'node:assert';
import { createKycMappingStore } from './kyc-mapping.mjs';

// --------------------------------------------------------------------------- 1. basic register + lookup

{
  const store = createKycMappingStore();
  const customerId = 'anc_ind_cst_123';
  const account = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

  const result = store.register(customerId, account);
  assert.strictEqual(result.customerId, customerId);
  assert.strictEqual(result.account, account);
  assert.ok(result.expiresAt > Date.now());

  const found = store.lookup(customerId);
  assert.strictEqual(found, account);

  console.log('✓ basic register + lookup');
}

// --------------------------------------------------------------------------- 2. lookup non-existent

{
  const store = createKycMappingStore();
  const found = store.lookup('anc_ind_cst_nonexistent');
  assert.strictEqual(found, null);

  console.log('✓ lookup non-existent');
}

// --------------------------------------------------------------------------- 3. remove

{
  const store = createKycMappingStore();
  const customerId = 'anc_ind_cst_456';
  const account = '0x1111111111111111111111111111111111111111';

  store.register(customerId, account);
  assert.strictEqual(store.lookup(customerId), account);

  const removed = store.remove(customerId);
  assert.strictEqual(removed, true);
  assert.strictEqual(store.lookup(customerId), null);

  console.log('✓ remove');
}

// --------------------------------------------------------------------------- 4. TTL expiry

{
  let currentTime = 1000000;
  const store = createKycMappingStore({ now: () => currentTime });

  const customerId = 'anc_ind_cst_789';
  const account = '0x2222222222222222222222222222222222222222';

  store.register(customerId, account);
  assert.strictEqual(store.lookup(customerId), account);

  // Advance time by 31 days (past the 30-day TTL)
  currentTime += 31 * 24 * 60 * 60 * 1000;

  const found = store.lookup(customerId);
  assert.strictEqual(found, null, 'mapping should have expired');

  console.log('✓ TTL expiry');
}

// --------------------------------------------------------------------------- 5. list

{
  const store = createKycMappingStore();

  store.register('cust_1', '0x1111111111111111111111111111111111111111');
  store.register('cust_2', '0x2222222222222222222222222222222222222222');

  const list = store.list();
  assert.strictEqual(list.length, 2);
  assert.ok(list.some((m) => m.customerId === 'cust_1'));
  assert.ok(list.some((m) => m.customerId === 'cust_2'));

  console.log('✓ list');
}

// --------------------------------------------------------------------------- 6. validation

{
  const store = createKycMappingStore();

  assert.throws(() => store.register(null, '0x1111111111111111111111111111111111111111'), /customerId and account required/);
  assert.throws(() => store.register('cust_1', null), /customerId and account required/);
  assert.throws(() => store.register('', '0x1111111111111111111111111111111111111111'), /customerId and account required/);

  console.log('✓ validation');
}

console.log('\n✅ all kyc-mapping tests passed');
