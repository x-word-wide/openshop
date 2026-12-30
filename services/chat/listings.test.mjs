// ListingStore anti-cheat rules.
import assert from 'node:assert';
import { ListingStore } from './listings.mjs';

const store = new ListingStore();

const listing = store.create({ sellerHandle: '@kemi', title: 'Logo design', priceKobo: '5000000', kind: 'task' });
assert.strictEqual(listing.sellerHandle, 'kemi');
assert.strictEqual(listing.status, 'active');

// zero price rejected
assert.throws(() => store.create({ sellerHandle: 'kemi', title: 'Other', priceKobo: '0' }), (e) => e.code === 'zero_price');
// float price rejected
assert.throws(() => store.create({ sellerHandle: 'kemi', title: 'Other', priceKobo: '10.5' }), (e) => e.code === 'invalid_amount');
// invalid kind rejected
assert.throws(() => store.create({ sellerHandle: 'kemi', title: 'Other', priceKobo: '100', kind: 'bogus' }), (e) => e.code === 'invalid_kind');
// duplicate active (seller, title) rejected
assert.throws(() => store.create({ sellerHandle: 'kemi', title: ' logo design ', priceKobo: '100' }), (e) => e.code === 'duplicate_listing');

// only the seller can unlist
assert.throws(() => store.unlist({ id: listing.id, sellerHandle: 'tunde' }), (e) => e.code === 'not_seller');
assert.strictEqual(store.unlist({ id: listing.id, sellerHandle: '@kemi' }).status, 'unlisted');
// second unlist of an unlisted listing throws
assert.throws(() => store.unlist({ id: listing.id, sellerHandle: 'kemi' }), (e) => e.code === 'not_active');

// after unlisting, the same (seller, title) can be re-listed
const reListed = store.create({ sellerHandle: 'kemi', title: 'Logo design', priceKobo: '6000000' });
assert.strictEqual(reListed.status, 'active');

// markSold only from active
assert.strictEqual(store.markSold(reListed.id).status, 'sold');
assert.throws(() => store.markSold(reListed.id), (e) => e.code === 'not_active');
assert.throws(() => store.get('nope'), (e) => e.code === 'unknown_listing');

console.log('listings.test.mjs OK');
