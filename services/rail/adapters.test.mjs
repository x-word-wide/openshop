// Test-only: rail adapter registry routing (§4.8) + GH/KE scaffold gating. No network
// or live credentials needed — the scaffolds are env-gated and expected to fail fast.
import assert from 'node:assert';
import { ADAPTERS, getAdapter, resolveRail } from './adapters.mjs';
import { ghRail } from './gh.mjs';
import { keRail } from './ke.mjs';

// Ensure the scaffolds start unconfigured regardless of ambient env (the env helper
// also falls back to the repo-root .env, which has no GH/KE rail keys).
delete process.env.GH_RAIL_API_KEY;
delete process.env.GH_RAIL_BASE_URL;
delete process.env.GH_RAIL_WEBHOOK_SECRET;
delete process.env.KE_RAIL_API_KEY;
delete process.env.KE_RAIL_BASE_URL;
delete process.env.KE_RAIL_WEBHOOK_SECRET;

// 1. registry lists all four rails with correct metadata
assert.deepStrictEqual(
  ADAPTERS.map((a) => a.railId),
  ['NG_ANCHOR', 'NG_PAYSTACK', 'GH_XXX', 'KE_XXX'],
);
assert.strictEqual(getAdapter('gh_xxx').countryCode, 'GH');
assert.strictEqual(getAdapter('KE_XXX').supportedAssets[0], 'KES');
assert.strictEqual(getAdapter('missing'), null);

// 2. resolveRail: matching countryCode badge -> local rail
assert.deepStrictEqual(resolveRail('GH', ['GHS']), {
  railId: 'GH_XXX', countryCode: 'GH', asset: 'GHS', local: true,
});
assert.deepStrictEqual(resolveRail('KE', ['KES']), {
  railId: 'KE_XXX', countryCode: 'KE', asset: 'KES', local: true,
});
// Nigeria picks the fiat-holding rail (NG_ANCHOR) before the card rail (NG_PAYSTACK)
assert.deepStrictEqual(resolveRail('NG', ['NGN']), {
  railId: 'NG_ANCHOR', countryCode: 'NG', asset: 'NGN', local: true,
});

// 3. resolveRail: no badge / unknown country / unsupported asset -> USDC fallback
const fallback = { railId: 'NG_ANCHOR', countryCode: 'NG', asset: 'USDC', local: false };
assert.deepStrictEqual(resolveRail(undefined, ['GHS']), fallback); // no badge
assert.deepStrictEqual(resolveRail('', ['KES']), fallback);        // empty badge
assert.deepStrictEqual(resolveRail('US', ['USD']), fallback);      // unknown country
assert.deepStrictEqual(resolveRail('GH', ['USD']), fallback);      // asset not offered locally

// 4. case-insensitive + empty-asset defaults to the adapter's own assets
assert.strictEqual(resolveRail('gh', ['ghs']).railId, 'GH_XXX');
assert.strictEqual(resolveRail('GH').railId, 'GH_XXX');

// 5. GH/KE scaffolds: sync methods throw PROVIDER_NOT_CONFIGURED without credentials
for (const rail of [ghRail, keRail]) {
  assert.throws(() => rail.verifyWebhook('{}', 'sig'), /PROVIDER_NOT_CONFIGURED/);
  assert.throws(() => rail.feesAndCaps(), /PROVIDER_NOT_CONFIGURED/);
}

// 6. ... and the async methods reject with the same error
for (const rail of [ghRail, keRail]) {
  await assert.rejects(() => rail.createWallet('u1', 'kyc1'), /PROVIDER_NOT_CONFIGURED/);
  await assert.rejects(() => rail.getBalance({ id: 'w' }), /PROVIDER_NOT_CONFIGURED/);
  await assert.rejects(() => rail.confirmInbound('ref-1'), /PROVIDER_NOT_CONFIGURED/);
  await assert.rejects(
    () => rail.initiatePayout({ id: 'w' }, 1000, { id: 'b' }),
    /PROVIDER_NOT_CONFIGURED/,
  );
  await assert.rejects(
    () => rail.signFundsHeld('a1', 1000, { id: 'v' }),
    /PROVIDER_NOT_CONFIGURED/,
  );
}

// 7. scaffold descriptors match their countryCode/asset metadata
assert.strictEqual(ghRail.railId, 'GH_XXX');
assert.strictEqual(ghRail.countryCode, 'GH');
assert.deepStrictEqual(ghRail.supportedAssets, ['GHS']);
assert.strictEqual(keRail.railId, 'KE_XXX');
assert.strictEqual(keRail.countryCode, 'KE');
assert.deepStrictEqual(keRail.supportedAssets, ['KES']);

console.log('rail adapters: OK (registry + resolveRail routing + GH/KE PROVIDER_NOT_CONFIGURED gating)');
