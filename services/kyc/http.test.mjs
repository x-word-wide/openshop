// Test-only: KYC verifier HTTP server — nullifier derivation, setKyc/linkAccount writes,
// verification reads, input validation. Runs a real server on an ephemeral port with an
// injected fake chain adapter (no network, no deployed registry).
import assert from 'node:assert';
import { keccak256, encodePacked } from 'viem';
import { createKycServer, deriveNullifier } from './http.mjs';

// --------------------------------------------------------------------------- helpers

async function withServer(deps, fn) {
  const server = createKycServer(deps);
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

const REGISTRY = '0x1111111111111111111111111111111111111111';
const TEST_ACCOUNT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

/// Fake chain adapter: records every call, stores KYC records in memory, returns
/// deterministic tx hashes. Mirrors the interface documented in http.mjs.
function fakeChain() {
  const calls = [];
  const records = new Map(); // nullifier -> { tier, countryCode }
  const links = new Map(); // account -> nullifier
  let txCount = 0;
  return {
    calls,
    records,
    links,
    async isVerified(nullifier) {
      calls.push({ name: 'isVerified', args: [nullifier] });
      return records.has(nullifier);
    },
    async isVerifiedAccount(account) {
      calls.push({ name: 'isVerifiedAccount', args: [account] });
      return links.has(account);
    },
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

// --------------------------------------------------------------------------- 1. health

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  const { status, json } = await req(base, 'GET', '/healthz');
  assert.strictEqual(status, 200);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.server, 'openshop-kyc');
  assert.strictEqual(json.registry, REGISTRY);
});

// --------------------------------------------------------------------------- 2. nullifier derivation

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  // string identity proof -> keccak256(encodePacked(['string'], proof))
  const { status, json } = await req(base, 'POST', '/kyc/derive-nullifier', {
    body: { identityProof: 'bvn:12345678901' },
  });
  assert.strictEqual(status, 200);
  assert.ok(/^0x[0-9a-fA-F]{64}$/.test(json.nullifier));
  assert.strictEqual(json.nullifier, keccak256(encodePacked(['string'], ['bvn:12345678901'])));

  // pre-hashed bytes32 passthrough
  const nullifier = '0x' + '1'.repeat(64);
  const r2 = await req(base, 'POST', '/kyc/derive-nullifier', { body: { identityProof: nullifier } });
  assert.strictEqual(r2.status, 200);
  assert.strictEqual(r2.json.nullifier, nullifier);

  // missing identityProof -> 400
  const r3 = await req(base, 'POST', '/kyc/derive-nullifier', { body: {} });
  assert.strictEqual(r3.status, 400);

  // derivation helper matches the endpoint
  assert.strictEqual(deriveNullifier('bvn:12345678901'), json.nullifier);
});

// --------------------------------------------------------------------------- 3. set KYC record

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  const { status, json } = await req(base, 'POST', '/kyc/set', {
    body: { identityProof: 'test:bvn:99999999999', tier: 1, countryCode: 'NG' },
  });
  assert.strictEqual(status, 200);
  assert.ok(json.txHash);
  assert.strictEqual(json.status, 'success');
  assert.strictEqual(json.countryCode, 'NG');
});

// --------------------------------------------------------------------------- 4. set validation

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  const missing = await req(base, 'POST', '/kyc/set', { body: { tier: 1, countryCode: 'NG' } });
  assert.strictEqual(missing.status, 400);

  const badTier = await req(base, 'POST', '/kyc/set', {
    body: { identityProof: 'test:bvn:88888888888', tier: 0, countryCode: 'NG' },
  });
  assert.strictEqual(badTier.status, 400);

  const badCountry = await req(base, 'POST', '/kyc/set', {
    body: { identityProof: 'test:bvn:88888888888', tier: 1, countryCode: 'Nigeria' },
  });
  assert.strictEqual(badCountry.status, 400);
});

// --------------------------------------------------------------------------- 5. link + verification reads

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  const nullifier = deriveNullifier('test:bvn:99999999999');

  // unknown nullifier / account -> verified: false
  const notVerified = await req(base, 'GET', `/kyc/is-nullifier-verified?nullifier=${nullifier}`);
  assert.strictEqual(notVerified.status, 200);
  assert.strictEqual(notVerified.json.verified, false);

  const notLinked = await req(base, 'GET', `/kyc/is-verified?account=${TEST_ACCOUNT}`);
  assert.strictEqual(notLinked.status, 200);
  assert.strictEqual(notLinked.json.verified, false);

  // set then read back
  const set = await req(base, 'POST', '/kyc/set', {
    body: { identityProof: 'test:bvn:99999999999', tier: 1, countryCode: 'NG' },
  });
  assert.strictEqual(set.status, 200);

  const verified = await req(base, 'GET', `/kyc/is-nullifier-verified?nullifier=${nullifier}`);
  assert.strictEqual(verified.status, 200);
  assert.strictEqual(verified.json.verified, true);

  // link then read back
  const link = await req(base, 'POST', '/kyc/link', {
    body: { account: TEST_ACCOUNT, nullifier },
  });
  assert.strictEqual(link.status, 200);
  assert.ok(link.json.txHash);
  assert.strictEqual(link.json.status, 'success');

  const accountVerified = await req(base, 'GET', `/kyc/is-verified?account=${TEST_ACCOUNT}`);
  assert.strictEqual(accountVerified.status, 200);
  assert.strictEqual(accountVerified.json.verified, true);
});

// --------------------------------------------------------------------------- 6. input validation on reads

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  const badAccount = await req(base, 'GET', '/kyc/is-verified?account=not-an-address');
  assert.strictEqual(badAccount.status, 400);

  const badNullifier = await req(base, 'GET', '/kyc/is-nullifier-verified?nullifier=0x1234');
  assert.strictEqual(badNullifier.status, 400);

  const badLink = await req(base, 'POST', '/kyc/link', {
    body: { account: TEST_ACCOUNT, nullifier: '0x1234' },
  });
  assert.strictEqual(badLink.status, 400);

  const notFound = await req(base, 'GET', '/kyc/nope');
  assert.strictEqual(notFound.status, 404);
});

// --------------------------------------------------------------------------- 7. factory guard

assert.throws(() => createKycServer({ registryAddress: REGISTRY }), /chain/);

// --------------------------------------------------------------------------- 8. initiate KYC (Anchor BVN)

await withServer({ registryAddress: REGISTRY, chain: fakeChain() }, async (base) => {
  // missing BVN -> 400
  const missingBvn = await req(base, 'POST', '/kyc/initiate', {
    body: { account: TEST_ACCOUNT },
  });
  assert.strictEqual(missingBvn.status, 400);

  // invalid BVN -> 400
  const badBvn = await req(base, 'POST', '/kyc/initiate', {
    body: { bvn: '123', account: TEST_ACCOUNT },
  });
  assert.strictEqual(badBvn.status, 400);

  // missing account -> 400
  const missingAccount = await req(base, 'POST', '/kyc/initiate', {
    body: { bvn: '12345678901' },
  });
  assert.strictEqual(missingAccount.status, 400);

  // invalid account -> 400
  const badAccount = await req(base, 'POST', '/kyc/initiate', {
    body: { bvn: '12345678901', account: 'not-an-address' },
  });
  assert.strictEqual(badAccount.status, 400);
});

console.log('kyc/http: OK (derivation, set/link writes, verification reads, validation, initiate)');
