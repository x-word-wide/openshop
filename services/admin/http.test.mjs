// Test-only: admin HTTP server — registry introspection, prepared-transaction actions
// (grant/revoke via registry, super-admin escape hatch, registry management, ADMIN_ROLE
// management), validation, rate limits, session lifecycle. Runs a real server on an
// ephemeral port with an injected fake chain adapter (no network, no deployed registry).
import assert from 'node:assert';
import { createAdminServer, createStore } from './http.mjs';

// --------------------------------------------------------------------------- helpers

async function withServer(deps, fn) {
  const server = createAdminServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function req(base, method, path, { body, headers } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(headers || {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  return { status: res.status, json, headers: res.headers };
}

const REGISTRY = '0x1111111111111111111111111111111111111111';
const KYC = '0x2222222222222222222222222222222222222222';
const CFG = '0x3333333333333333333333333333333333333333';
const VERIFIER_ROLE = '0x' + 'ab'.repeat(32);
const OPERATOR_ROLE = '0x' + 'cd'.repeat(32);
const ADMIN_ROLE = '0x' + 'ef'.repeat(32);
const SUPER_ADMIN_ROLE = '0x' + '12'.repeat(32);
const ALICE = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const BOB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

/// Fake chain adapter: records every call, returns canned introspection data and
/// deterministic prepared transactions. Mirrors the interface documented in http.mjs.
function fakeChain() {
  const calls = [];
  const record = (name, args) => {
    calls.push({ name, args });
    return { to: REGISTRY, data: '0xdeadbeef', value: '0' };
  };
  return {
    calls,
    async listManaged() {
      calls.push({ name: 'listManaged' });
      return [
        { contract: KYC, registered: true, roleWhitelisted: true },
        { contract: CFG, registered: true, roleWhitelisted: true },
      ];
    },
    async listWhitelisted() {
      calls.push({ name: 'listWhitelisted' });
      return [{ contract: KYC, role: VERIFIER_ROLE }];
    },
    async roleHolders(contract, role) {
      calls.push({ name: 'roleHolders', args: { contract, role } });
      return [ALICE];
    },
    async hasRole(role, account) {
      calls.push({ name: 'hasRole', args: { role, account } });
      return account === ALICE;
    },
    async canManage(account, contract, role) {
      calls.push({ name: 'canManage', args: { account, contract, role } });
      return account === ALICE && contract === KYC && role === VERIFIER_ROLE;
    },
    async grantRoleOn(args) { return record('grantRoleOn', args); },
    async revokeRoleOn(args) { return record('revokeRoleOn', args); },
    async grantRoleOnAsSuper(args) { return record('grantRoleOnAsSuper', args); },
    async revokeRoleOnAsSuper(args) { return record('revokeRoleOnAsSuper', args); },
    async register(args) { return record('register', args); },
    async unregister(args) { return record('unregister', args); },
    async whitelistRole(args) { return record('whitelistRole', args); },
    async unwhitelistRole(args) { return record('unwhitelistRole', args); },
    async grantAdminRole(args) { return record('grantAdminRole', args); },
    async revokeAdminRole(args) { return record('revokeAdminRole', args); },
  };
}

// --------------------------------------------------------------------------- 1. health

await withServer({ chain: fakeChain() }, async (base) => {
  const { status, json } = await req(base, 'GET', '/healthz');
  assert.strictEqual(status, 200);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.server, 'openshop-admin');
  assert.strictEqual(json.chain, true);
});

// Missing chain adapter -> constructor throws.
assert.throws(() => createAdminServer({}), /chain/);

// --------------------------------------------------------------------------- 2. registry introspection

await withServer({ chain: fakeChain() }, async (base) => {
  const { status, json } = await req(base, 'GET', '/admin/registry');
  assert.strictEqual(status, 200);
  assert.strictEqual(json.managed.length, 2);
  assert.strictEqual(json.managed[0].contract, KYC);
  assert.strictEqual(json.managed[0].registered, true);
  assert.strictEqual(json.whitelisted.length, 1);
  assert.strictEqual(json.whitelisted[0].role, VERIFIER_ROLE);
});

// --------------------------------------------------------------------------- 3. role holders

await withServer({ chain: fakeChain() }, async (base) => {
  const ok = await req(
    base,
    'GET',
    `/admin/role-holders?contract=${KYC}&role=${VERIFIER_ROLE}`,
  );
  assert.strictEqual(ok.status, 200);
  assert.deepStrictEqual(ok.json.holders, [ALICE]);

  // Missing params -> 400.
  const missing = await req(base, 'GET', '/admin/role-holders?contract=x');
  assert.strictEqual(missing.status, 400);

  // Bad role (not bytes32) -> 400.
  const badRole = await req(base, 'GET', `/admin/role-holders?contract=${KYC}&role=0x1234`);
  assert.strictEqual(badRole.status, 400);
});

// --------------------------------------------------------------------------- 4. can-manage

await withServer({ chain: fakeChain() }, async (base) => {
  const yes = await req(
    base,
    'GET',
    `/admin/can-manage?account=${ALICE}&contract=${KYC}&role=${VERIFIER_ROLE}`,
  );
  assert.strictEqual(yes.status, 200);
  assert.strictEqual(yes.json.allowed, true);

  const no = await req(
    base,
    'GET',
    `/admin/can-manage?account=${BOB}&contract=${KYC}&role=${VERIFIER_ROLE}`,
  );
  assert.strictEqual(no.status, 200);
  assert.strictEqual(no.json.allowed, false);

  const missing = await req(base, 'GET', '/admin/can-manage?account=x');
  assert.strictEqual(missing.status, 400);
});

// --------------------------------------------------------------------------- 5. grant / revoke (ADMIN_ROLE path)

await withServer({ chain: fakeChain() }, async (base) => {
  const grant = await req(base, 'POST', '/admin/grant', {
    body: { contract: KYC, role: VERIFIER_ROLE, account: BOB, caller: ALICE },
  });
  assert.strictEqual(grant.status, 200);
  assert.strictEqual(grant.json.tx.to, REGISTRY);
  assert.strictEqual(grant.json.tx.data, '0xdeadbeef');
  assert.strictEqual(grant.json.tx.value, '0');

  const revoke = await req(base, 'POST', '/admin/revoke', {
    body: { contract: KYC, role: VERIFIER_ROLE, account: BOB, caller: ALICE },
  });
  assert.strictEqual(revoke.status, 200);
  assert.ok(revoke.json.tx);

  // Validation: bad role -> 400.
  const bad = await req(base, 'POST', '/admin/grant', {
    body: { contract: KYC, role: 'nope', account: BOB },
  });
  assert.strictEqual(bad.status, 400);

  // Validation: missing account -> 400.
  const noAccount = await req(base, 'POST', '/admin/grant', {
    body: { contract: KYC, role: VERIFIER_ROLE },
  });
  assert.strictEqual(noAccount.status, 400);
});

// --------------------------------------------------------------------------- 6. super-admin escape hatch

await withServer({ chain: fakeChain() }, async (base) => {
  const grant = await req(base, 'POST', '/admin/grant-super', {
    body: { contract: KYC, role: VERIFIER_ROLE, account: BOB, caller: ALICE },
  });
  assert.strictEqual(grant.status, 200);
  assert.ok(grant.json.tx);

  const revoke = await req(base, 'POST', '/admin/revoke-super', {
    body: { contract: KYC, role: VERIFIER_ROLE, account: BOB, caller: ALICE },
  });
  assert.strictEqual(revoke.status, 200);
  assert.ok(revoke.json.tx);

  const bad = await req(base, 'POST', '/admin/grant-super', {
    body: { contract: 'x', role: VERIFIER_ROLE, account: BOB },
  });
  assert.strictEqual(bad.status, 400);
});

// --------------------------------------------------------------------------- 7. registry management

await withServer({ chain: fakeChain() }, async (base) => {
  const reg = await req(base, 'POST', '/admin/register', {
    body: { contract: CFG, roleWhitelisted: true, caller: ALICE },
  });
  assert.strictEqual(reg.status, 200);
  assert.ok(reg.json.tx);

  const unreg = await req(base, 'POST', '/admin/unregister', {
    body: { contract: CFG, caller: ALICE },
  });
  assert.strictEqual(unreg.status, 200);
  assert.ok(unreg.json.tx);

  const wl = await req(base, 'POST', '/admin/whitelist-role', {
    body: { contract: CFG, role: OPERATOR_ROLE, caller: ALICE },
  });
  assert.strictEqual(wl.status, 200);
  assert.ok(wl.json.tx);

  const unwl = await req(base, 'POST', '/admin/unwhitelist-role', {
    body: { contract: CFG, role: OPERATOR_ROLE, caller: ALICE },
  });
  assert.strictEqual(unwl.status, 200);
  assert.ok(unwl.json.tx);

  // Validation: register without contract -> 400.
  const badReg = await req(base, 'POST', '/admin/register', { body: {} });
  assert.strictEqual(badReg.status, 400);

  // Validation: whitelist-role without role -> 400.
  const badWl = await req(base, 'POST', '/admin/whitelist-role', {
    body: { contract: CFG },
  });
  assert.strictEqual(badWl.status, 400);
});

// --------------------------------------------------------------------------- 8. ADMIN_ROLE management

await withServer({ chain: fakeChain() }, async (base) => {
  const grant = await req(base, 'POST', '/admin/grant-admin', {
    body: { account: BOB, caller: ALICE },
  });
  assert.strictEqual(grant.status, 200);
  assert.ok(grant.json.tx);

  const revoke = await req(base, 'POST', '/admin/revoke-admin', {
    body: { account: BOB, caller: ALICE },
  });
  assert.strictEqual(revoke.status, 200);
  assert.ok(revoke.json.tx);

  const bad = await req(base, 'POST', '/admin/grant-admin', { body: {} });
  assert.strictEqual(bad.status, 400);
});

// --------------------------------------------------------------------------- 9. caller identity is passed through

await withServer({ chain: fakeChain() }, async (base) => {
  await req(base, 'POST', '/admin/grant', {
    body: { contract: KYC, role: VERIFIER_ROLE, account: BOB, caller: ALICE },
  });
  const chain = fakeChain();
  // Re-run with a recording chain to assert the caller is forwarded to the adapter.
  const server = createAdminServer({ chain });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base2 = `http://127.0.0.1:${server.address().port}`;
  await req(base2, 'POST', '/admin/grant', {
    body: { contract: KYC, role: VERIFIER_ROLE, account: BOB, caller: ALICE },
  });
  await new Promise((r) => server.close(r));
  const grantCall = chain.calls.find((c) => c.name === 'grantRoleOn');
  assert.ok(grantCall, 'grantRoleOn should have been called');
  assert.strictEqual(grantCall.args.by, ALICE);
  void base;
});

// --------------------------------------------------------------------------- 10. rate limits on writes

await withServer(
  {
    chain: fakeChain(),
    rateLimits: { writePerIp: { max: 2, windowMs: 60_000 } },
  },
  async (base) => {
    const body = { contract: KYC, role: VERIFIER_ROLE, account: BOB };
    assert.strictEqual((await req(base, 'POST', '/admin/grant', { body })).status, 200);
    assert.strictEqual((await req(base, 'POST', '/admin/grant', { body })).status, 200);
    assert.strictEqual((await req(base, 'POST', '/admin/grant', { body })).status, 429);
    // Reads are not rate limited.
    assert.strictEqual((await req(base, 'GET', '/admin/registry')).status, 200);
  },
);

// --------------------------------------------------------------------------- 11. session lifecycle

await withServer({ chain: fakeChain() }, async (base) => {
  const none = await req(base, 'GET', '/admin/session');
  assert.strictEqual(none.status, 401);

  const bad = await req(base, 'GET', '/admin/session', {
    headers: { authorization: 'Bearer nope' },
  });
  assert.strictEqual(bad.status, 401);

  const store = createStore();
  const { token } = store.issueSession({ method: 'admin', sub: ALICE });
  const server = createAdminServer({ store, chain: fakeChain() });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base2 = `http://127.0.0.1:${server.address().port}`;
  const me = await req(base2, 'GET', '/admin/session', {
    headers: { authorization: `Bearer ${token}` },
  });
  assert.strictEqual(me.status, 200);
  assert.strictEqual(me.json.identity.method, 'admin');
  await new Promise((r) => server.close(r));
});

// --------------------------------------------------------------------------- 12. 404 + CORS

await withServer({ chain: fakeChain() }, async (base) => {
  const nf = await req(base, 'GET', '/admin/nope');
  assert.strictEqual(nf.status, 404);

  const res = await fetch(base + '/healthz');
  assert.strictEqual(res.headers.get('access-control-allow-origin'), '*');
});

// --------------------------------------------------------------------------- 13. store unit checks (rate limit, session TTL)

{
  let t = 1_000_000;
  const store = createStore({ now: () => t, ttlMs: 1000 });

  // Rate limit: fixed window.
  const rl = { max: 2, windowMs: 1000 };
  assert.strictEqual(store.rateLimit('k', rl).ok, true);
  assert.strictEqual(store.rateLimit('k', rl).ok, true);
  assert.strictEqual(store.rateLimit('k', rl).ok, false);
  t += 1001;
  assert.strictEqual(store.rateLimit('k', rl).ok, true);

  // Session TTL.
  const { token } = store.issueSession({ method: 'x' });
  assert.ok(store.getSession(token));
  t += 1001;
  assert.strictEqual(store.getSession(token), null);
}

console.log(
  'admin-http: OK (health + registry introspection + role-holders + can-manage + grant/revoke + super escape hatch + registry management + ADMIN_ROLE management + caller passthrough + rate limits + session lifecycle + 404/CORS + store units)',
);
