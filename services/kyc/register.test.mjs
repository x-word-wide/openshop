// Test-only: KYC registration endpoint — register, lookup, remove, list.
import assert from 'node:assert';
import { createRegisterServer } from './register.mjs';
import { createKycMappingStore } from './kyc-mapping.mjs';

// --------------------------------------------------------------------------- helpers

async function withServer(deps, fn) {
  const server = createRegisterServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function req(base, method, path, { body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json };
}

// --------------------------------------------------------------------------- 1. health

await withServer({}, async (base) => {
  const { status, json } = await req(base, 'GET', '/healthz');
  assert.strictEqual(status, 200);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.server, 'openshop-kyc-register');
});

console.log('✓ health');

// --------------------------------------------------------------------------- 2. register

await withServer({ mappingStore: createKycMappingStore() }, async (base) => {
  const customerId = 'anc_ind_cst_123';
  const account = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

  const { status, json } = await req(base, 'POST', '/kyc/register', {
    body: { customerId, account },
  });

  assert.strictEqual(status, 200);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.customerId, customerId);
  assert.strictEqual(json.account, account);
  assert.ok(json.expiresAt > Date.now());
});

console.log('✓ register');

// --------------------------------------------------------------------------- 3. register validation

await withServer({ mappingStore: createKycMappingStore() }, async (base) => {
  // missing customerId
  const r1 = await req(base, 'POST', '/kyc/register', {
    body: { account: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' },
  });
  assert.strictEqual(r1.status, 400);

  // missing account
  const r2 = await req(base, 'POST', '/kyc/register', {
    body: { customerId: 'anc_ind_cst_123' },
  });
  assert.strictEqual(r2.status, 400);

  // invalid account
  const r3 = await req(base, 'POST', '/kyc/register', {
    body: { customerId: 'anc_ind_cst_123', account: 'not-an-address' },
  });
  assert.strictEqual(r3.status, 400);
});

console.log('✓ register validation');

// --------------------------------------------------------------------------- 4. lookup

await withServer({ mappingStore: createKycMappingStore() }, async (base) => {
  const customerId = 'anc_ind_cst_456';
  const account = '0x1111111111111111111111111111111111111111';

  await req(base, 'POST', '/kyc/register', { body: { customerId, account } });

  const { status, json } = await req(base, 'GET', `/kyc/lookup?customerId=${customerId}`);
  assert.strictEqual(status, 200);
  assert.strictEqual(json.customerId, customerId);
  assert.strictEqual(json.account, account);
});

console.log('✓ lookup');

// --------------------------------------------------------------------------- 5. lookup non-existent

await withServer({ mappingStore: createKycMappingStore() }, async (base) => {
  const { status } = await req(base, 'GET', '/kyc/lookup?customerId=nonexistent');
  assert.strictEqual(status, 404);
});

console.log('✓ lookup non-existent');

// --------------------------------------------------------------------------- 6. remove

await withServer({ mappingStore: createKycMappingStore() }, async (base) => {
  const customerId = 'anc_ind_cst_789';
  const account = '0x2222222222222222222222222222222222222222';

  await req(base, 'POST', '/kyc/register', { body: { customerId, account } });

  const { status, json } = await req(base, 'DELETE', `/kyc/register?customerId=${customerId}`);
  assert.strictEqual(status, 200);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.removed, true);

  // Verify it's gone
  const r2 = await req(base, 'GET', `/kyc/lookup?customerId=${customerId}`);
  assert.strictEqual(r2.status, 404);
});

console.log('✓ remove');

// --------------------------------------------------------------------------- 7. list

await withServer({ mappingStore: createKycMappingStore() }, async (base) => {
  await req(base, 'POST', '/kyc/register', {
    body: { customerId: 'cust_1', account: '0x1111111111111111111111111111111111111111' },
  });
  await req(base, 'POST', '/kyc/register', {
    body: { customerId: 'cust_2', account: '0x2222222222222222222222222222222222222222' },
  });

  const { status, json } = await req(base, 'GET', '/kyc/list');
  assert.strictEqual(status, 200);
  assert.strictEqual(json.mappings.length, 2);
  assert.ok(json.mappings.some((m) => m.customerId === 'cust_1'));
  assert.ok(json.mappings.some((m) => m.customerId === 'cust_2'));
});

console.log('✓ list');

console.log('\n✅ all register tests passed');
