// NegotiationStore anti-cheat rules.
import assert from 'node:assert';
import { NegotiationStore } from './offers.mjs';

let now = 1_700_000_000_000;
const store = new NegotiationStore({ now: () => now });

const offer = store.propose({ listingId: 'L1', buyerHandle: '@tunde', sellerHandle: 'kemi', priceKobo: '4000000' });
assert.strictEqual(offer.buyerHandle, 'tunde');
assert.strictEqual(offer.status, 'pending');

// duplicate pending offer by the same buyer on the same listing
assert.throws(() => store.propose({ listingId: 'L1', buyerHandle: 'tunde', sellerHandle: 'kemi', priceKobo: '3900000' }), (e) => e.code === 'duplicate_offer');
// buyer === seller
assert.throws(() => store.propose({ listingId: 'L1', buyerHandle: 'kemi', sellerHandle: 'kemi', priceKobo: '100' }), (e) => e.code === 'same_party');
// zero price
assert.throws(() => store.propose({ listingId: 'L1', buyerHandle: 'tunde', sellerHandle: 'kemi', priceKobo: '0' }), (e) => e.code === 'zero_price');

// self-counter rejected (lastBy is the buyer)
assert.throws(() => store.counter({ offerId: offer.id, byHandle: 'tunde', priceKobo: '4500000', maxPriceKobo: '5000000' }), (e) => e.code === 'self_counter');
// third party cannot counter
assert.throws(() => store.counter({ offerId: offer.id, byHandle: 'amina', priceKobo: '4500000', maxPriceKobo: '5000000' }), (e) => e.code === 'not_party');
// unchanged price rejected
assert.throws(() => store.counter({ offerId: offer.id, byHandle: 'kemi', priceKobo: '4000000', maxPriceKobo: '5000000' }), (e) => e.code === 'unchanged_price');
// above ceiling rejected
assert.throws(() => store.counter({ offerId: offer.id, byHandle: 'kemi', priceKobo: '5000001', maxPriceKobo: '5000000' }), (e) => e.code === 'above_ceiling');

const countered = store.counter({ offerId: offer.id, byHandle: 'kemi', priceKobo: '4500000', maxPriceKobo: '5000000' });
assert.strictEqual(countered.priceKobo, '4500000');

// only the seller can accept
assert.throws(() => store.accept({ offerId: offer.id, sellerHandle: 'tunde' }), (e) => e.code === 'not_seller');
assert.strictEqual(store.accept({ offerId: offer.id, sellerHandle: '@kemi' }).status, 'accepted');
// accepted offer is no longer pending
assert.throws(() => store.counter({ offerId: offer.id, byHandle: 'tunde', priceKobo: '4400000', maxPriceKobo: '5000000' }), (e) => e.code === 'not_pending');

// expiry: expired offers cannot be accepted
const offer2 = store.propose({ listingId: 'L2', buyerHandle: 'tunde', sellerHandle: 'kemi', priceKobo: '100', ttlMs: 1000 });
now += 2000; // past expiry
assert.throws(() => store.accept({ offerId: offer2.id, sellerHandle: 'kemi' }), (e) => e.code === 'expired_offer');

console.log('offers.test.mjs OK');
