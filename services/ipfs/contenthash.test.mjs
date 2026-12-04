// Test-only: EIP-1577 IPFS contenthash encoding + storefront pinning (deterministic).
import assert from 'node:assert';
import { ipfsContenthash, pinStorefront } from './contenthash.mjs';

// 1. contenthash = 0xe3 || len || bytes (EIP-1577)
assert.strictEqual(
  ipfsContenthash(Buffer.from([0x01, 0x70, 0x12, 0x20])),
  '0xe30401701220'
);

// 2. deterministic pinning produces a stable contenthash for the same content
const a = await pinStorefront({ title: 'OpenShop storefront', price: 100 });
const b = await pinStorefront({ title: 'OpenShop storefront', price: 100 });
assert.strictEqual(a.contenthash, b.contenthash);
assert.strictEqual(a.contenthash.startsWith('0xe3'), true); // IPFS proto

// 3. different content -> different contenthash
const c = await pinStorefront({ title: 'Another storefront' });
assert.notStrictEqual(a.contenthash, c.contenthash);

console.log('ipfs contenthash: OK (EIP-1577 encoding + deterministic storefront pinning)');
