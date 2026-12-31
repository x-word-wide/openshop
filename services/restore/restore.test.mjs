// Restore/migration invariants: phone normalization, claim rules (one wallet
// per profile, suspended blocked, idempotent re-claim), importer field
// exclusions (no bank details / balances / plaintext contacts in output), and
// the full HTTP flow OTP-session + wallet signature -> bound profile.

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { privateKeyToAccount } from 'viem/accounts';
import {
  createRestoreStore,
  normalizePhone,
  phoneHashOf,
} from './store.mjs';
import { createAuthServer } from '../auth/http.mjs';
import { buildProfiles, collectFromDump } from '../../scripts/import-buychat-profiles.mjs';

// ---------------------------------------------------------------- phone utils
assert.equal(normalizePhone('0803 123 4567'), '+2348031234567');
assert.equal(normalizePhone('0803-123-4567'), '+2348031234567');
assert.equal(normalizePhone('(0803) 123.4567'), '+2348031234567');
assert.equal(normalizePhone('+234 803 123 4567'), '+2348031234567');
assert.equal(normalizePhone('(+234) 803-123-4567'), '+2348031234567');
assert.equal(normalizePhone('+2348031234567'), '+2348031234567');
assert.equal(normalizePhone('2348031234567'), '+2348031234567');
assert.equal(normalizePhone('23408031234567'), '+2348031234567');
assert.equal(normalizePhone('8031234567'), '+2348031234567');
assert.equal(normalizePhone('tel:+2348031234567'), '+2348031234567');
assert.equal(normalizePhone('002348031234567'), '+2348031234567');
assert.equal(normalizePhone('+23408031234567'), '+2348031234567');
assert.equal(normalizePhone('123'), null);
assert.equal(normalizePhone('+1 (555) 010-2030'), '+15550102030');
assert.equal(normalizePhone('not-a-phone'), null);
assert.equal(normalizePhone(''), null);
assert.equal(phoneHashOf('08031234567'), phoneHashOf('+2348031234567'));
assert.notEqual(phoneHashOf('08031234567'), phoneHashOf('08039876543'));
console.log('restore: phone normalization OK');

// ------------------------------------------------------------------- fixtures
const WALLET_A = '0x1111111111111111111111111111111111111111';
const WALLET_B = '0x2222222222222222222222222222222222222222';

function fixtureProfile(overrides = {}) {
  return {
    legacyId: 'u1',
    username: 'adaeze',
    displayName: 'Adaeze Okafor',
    firstNameInitial: 'A',
    photoUrl: '/uploads/a.jpg',
    phoneHash: phoneHashOf('08031234567'),
    phoneMask: '+234 ••• ••• 4567',
    phoneVerified: true,
    emailHash: 'x',
    emailMask: 'a•••@example.com',
    role: 'vendor',
    activeRole: 'vendor',
    isVendor: true,
    isDispatcher: false,
    isPartner: false,
    verificationTier: 'tier2',
    kycVerified: true,
    city: 'Lagos',
    state: 'Lagos',
    createdAt: '2024-01-01',
    isSuspended: false,
    isGuest: false,
    hasLegacyBalance: true,
    rating: 4.8,
    totalReviews: 12,
    favoritesCount: 2,
    favoriteListingsCount: 0,
    vendor: { businessName: 'Adaeze Stores', offersDelivery: true },
    business: null,
    ...overrides,
  };
}

// ----------------------------------------------------------------- store rules
{
  const store = createRestoreStore({
    profiles: [
      fixtureProfile(),
      fixtureProfile({ legacyId: 'u2', phoneHash: phoneHashOf('08039876543'), isSuspended: true }),
    ],
    persist: false,
  });
  assert.equal(store.findByPhone('0803 123 4567').legacyId, 'u1');
  assert.equal(store.findByPhone('+2340000000000'), null);

  const first = store.claim('u1', WALLET_A);
  assert.equal(first.alreadyBound, false);
  assert.equal(first.profile.displayName, 'Adaeze Okafor');
  // idempotent re-claim by the same wallet
  assert.equal(store.claim('u1', WALLET_A.toUpperCase().replace('0X', '0x')).alreadyBound, true);
  // a second wallet cannot steal the profile
  assert.throws(() => store.claim('u1', WALLET_B), (e) => e.code === 'already-claimed' && e.status === 409);
  // suspended profiles cannot be claimed at all
  assert.throws(() => store.claim('u2', WALLET_B), (e) => e.code === 'suspended' && e.status === 403);
  // one wallet cannot bind two legacy profiles
  const store2 = createRestoreStore({
    profiles: [fixtureProfile(), fixtureProfile({ legacyId: 'u3', phoneHash: phoneHashOf('08031112222') })],
    persist: false,
  });
  store2.claim('u1', WALLET_A);
  assert.throws(() => store2.claim('u3', WALLET_A), (e) => e.code === 'wallet-bound-elsewhere');
  assert.equal(store.legacyForWallet(WALLET_A).legacyId, 'u1');
  console.log('restore: store claim rules OK');
}

// ------------------------------------------------------------- importer exclusions
{
  const sql = [
    'COPY public.users (id, phone, phone_verified, username, first_name, middle_name, last_name, email, photo_url, role, active_role, is_vendor, is_dispatcher, is_partner, verification_tier, wallet_balance, coin_balance, rating, total_reviews, is_suspended, is_guest, city, state, created_at, active_business_id) FROM stdin;',
    ['u1', '08031234567', 't', 'adaeze', 'Adaeze', '\\N', 'Okafor', 'adaeze@example.com', '/uploads/a.jpg', 'vendor', 'vendor', 't', 'f', 'f', 'tier2', '5000', '120', '4.8', '12', 'f', 'f', 'Lagos', 'Lagos', '2024-01-01 00:00:00+00', 'b1'].join('\t'),
    '\\.',
    'COPY public.vendor_profiles (id, user_id, business_name, business_description, bank_details, is_available, offers_delivery) FROM stdin;',
    ['v1', 'u1', 'Adaeze Stores', 'We sell things', 'SECRET-BANK-DETAILS', 't', 't'].join('\t'),
    '\\.',
    'COPY public.businesses (id, owner_id, name, slug, rc_number, tax_id, default_bank_account_id, logo_url, verification_status, is_active) FROM stdin;',
    ['b1', 'u1', 'Adaeze Stores', 'adaeze-stores', 'RC-SECRET-1', 'TAX-SECRET-1', 'BANK-SECRET-1', '/uploads/logo.png', 'verified', 't'].join('\t'),
    '\\.',
    'COPY public.verified_identities (id, kind, hash, user_id, created_at) FROM stdin;',
    ['k1', 'bvn', 'deadbeef', 'u1', '2024-02-01'].join('\t'),
    '\\.',
    'COPY public.commerce_signals (id, payload) FROM stdin;',
    ['s1', 'SHOULD-BE-SKIPPED'].join('\t'),
    ['s2', 'ALSO-SKIPPED'].join('\t'),
    '\\.',
    'COPY public.favorites (id, user_id, target_type, target_id, created_at) FROM stdin;',
    ['f1', 'u1', 'listing', 'l1', '2024-03-01'].join('\t'),
    ['f2', 'u1', 'vendor', 'v9', '2024-03-02'].join('\t'),
    '\\.',
    '',
  ].join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'buychat-import-'));
  const dumpPath = join(dir, 'fixture.sql.gz');
  writeFileSync(dumpPath, gzipSync(sql));

  const tables = await collectFromDump(dumpPath);
  assert.equal(tables.users.length, 1);
  assert.equal(tables.vendor_profiles.length, 1);
  const profiles = buildProfiles(tables);
  assert.equal(profiles.length, 1);
  const p = profiles[0];
  assert.equal(p.displayName, 'Adaeze Okafor');
  assert.equal(p.phoneMask, '+234 ••• ••• 4567');
  assert.equal(p.kycVerified, true);
  assert.equal(p.hasLegacyBalance, true);
  assert.equal(p.favoritesCount, 2);
  assert.equal(p.vendor.businessName, 'Adaeze Stores');
  assert.equal(p.business.slug, 'adaeze-stores');

  const serialized = JSON.stringify(profiles);
  for (const forbidden of [
    '08031234567', // plaintext phone
    'adaeze@example.com', // plaintext email
    'SECRET-BANK-DETAILS',
    'RC-SECRET-1',
    'TAX-SECRET-1',
    'BANK-SECRET-1',
    'SHOULD-BE-SKIPPED',
    '"5000"', // balance amounts must not survive (boolean flag only)
    '"120"',
  ]) {
    assert.ok(!serialized.includes(forbidden), `import output leaked: ${forbidden}`);
  }
  // …and the hash is what lookup uses.
  const store = createRestoreStore({ profiles, persist: false });
  assert.equal(store.findByPhone('+2348031234567').legacyId, 'u1');
  console.log('restore: importer exclusions OK');
}

// --------------------------------------------------------------- HTTP end-to-end
{
  const delivered = [];
  const store = createRestoreStore({
    profiles: [
      fixtureProfile(),
      fixtureProfile({ legacyId: 'u2', username: 'suspended', phoneHash: phoneHashOf('08039876543'), isSuspended: true }),
    ],
    persist: false,
  });
  const server = createAuthServer({
    deliver: async (m) => delivered.push(m),
    restore: store,
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { body, token } = {}) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  try {
    // lookup (unauthenticated, masked)
    const lk = await call('POST', '/restore/lookup', { body: { phone: '08031234567' } });
    assert.equal(lk.status, 200);
    assert.equal(lk.json.found, true);
    assert.equal(lk.json.maskedName, 'A•••');
    assert.ok(!JSON.stringify(lk.json).includes('Okafor'));
    assert.equal((await call('POST', '/restore/lookup', { body: { phone: '08030000000' } })).json.found, false);

    // OTP phone sign-in -> session proves the phone
    const otpReq = await call('POST', '/auth/otp/request', { body: { channel: 'phone', destination: '08031234567' } });
    assert.equal(otpReq.status, 200);
    const code = delivered[delivered.length - 1].code;
    const verified = await call('POST', '/auth/otp/verify', { body: { challengeId: otpReq.json.challengeId, code } });
    assert.equal(verified.status, 200);
    const token = verified.json.session.token;

    const me = await call('GET', '/restore/me', { token });
    assert.equal(me.json.found, true);
    assert.equal(me.json.bound, false);
    assert.equal(me.json.profile.displayName, 'Adaeze Okafor');

    const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
    const ch = await call('GET', `/restore/challenge?wallet=${account.address}`, { token });
    assert.equal(ch.status, 200);
    const signature = await account.signMessage({ message: ch.json.message });
    const claim = await call('POST', '/restore/claim', { token, body: { nonce: ch.json.nonce, signature } });
    assert.equal(claim.status, 200, JSON.stringify(claim.json));
    assert.equal(claim.json.ok, true);
    assert.equal(claim.json.profile.username, 'adaeze');

    // wallet now resolves back to the profile without any session
    const byWallet = await call('GET', `/restore/by-wallet?wallet=${account.address}`);
    assert.equal(byWallet.json.bound, true);
    assert.equal(byWallet.json.profile.legacyId, 'u1');

    // a different wallet cannot take the profile over
    const other = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
    const ch2 = await call('GET', `/restore/challenge?wallet=${other.address}`, { token });
    assert.equal(ch2.status, 409);

    // without a phone-proven session, /restore/me refuses
    assert.equal((await call('GET', '/restore/me')).status, 401);

    // suspended account: found by lookup/me, challenge refused
    const otp2 = await call('POST', '/auth/otp/request', { body: { channel: 'phone', destination: '08039876543' } });
    const code2 = delivered[delivered.length - 1].code;
    const v2 = await call('POST', '/auth/otp/verify', { body: { challengeId: otp2.json.challengeId, code: code2 } });
    const token2 = v2.json.session.token;
    const me2 = await call('GET', '/restore/me', { token: token2 });
    assert.equal(me2.json.suspended, true);
    const ch3 = await call('GET', `/restore/challenge?wallet=${other.address}`, { token: token2 });
    assert.equal(ch3.status, 403);
    console.log('restore: HTTP OTP + wallet-signature claim flow OK');
  } finally {
    server.close();
  }
}

console.log('restore.test: OK (normalization + claim rules + importer exclusions + HTTP claim flow)');
