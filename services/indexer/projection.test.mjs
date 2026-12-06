// Test-only: wallet projection — FoodBarn balance math + escrow attribution + locked balance.
import assert from 'node:assert';
import { project, balanceOf, activityFor } from './projection.mjs';

const ANVIL = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ALICE = '0x1111111111111111111111111111111111111111';
const BUYER = '0x2222222222222222222222222222222222222222';
const SELLER = '0x3333333333333333333333333333333333333333';

// Normalized events mirroring the indexer's ledger shape (args already stringified).
// Escrow `Created` events now carry buyer/seller (attached by indexer calldata decoding).
const events = [
  { surface: 'foodbarn', event: 'Funded', args: { user: ANVIL, amount: '10000', nonce: '0x1' }, block: '10', tx: '0xa' },
  { surface: 'foodbarn', event: 'Funded', args: { user: ALICE, amount: '50000', nonce: '0x2' }, block: '10', tx: '0xb' },
  { surface: 'foodbarn', event: 'BoxesMarked', args: { user: ANVIL, amount: '10000', food: '9000', fee: '1000' }, block: '11', tx: '0xc' },
  { surface: 'foodbarn', event: 'Dispatched', args: { user: ANVIL, food: '9000', fee: '1000' }, block: '11', tx: '0xd' },
  { surface: 'foodbarn', event: 'Refunded', args: { user: ALICE, amount: '50000' }, block: '12', tx: '0xe' },
  { surface: 'foodbarn', event: 'Funded', args: { user: ALICE, amount: '20000', nonce: '0x3' }, block: '13', tx: '0xf' },
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xAg', fundedAmount: '1100', fee: '100' }, block: '13', tx: '0x10' },
  { surface: 'escrow', event: 'Funded', args: { agreementId: '0xAg', receiptNonce: '0x1', amount: '1100' }, block: '13', tx: '0x11' },
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xAg2', fundedAmount: '2200', fee: '200', buyer: BUYER, seller: SELLER }, block: '14', tx: '0x12' },
  { surface: 'escrow', event: 'Funded', args: { agreementId: '0xAg2', receiptNonce: '0x2', amount: '2200' }, block: '14', tx: '0x13' },
  { surface: 'escrow', event: 'RoleGranted', args: { role: '0x0', account: ANVIL, sender: ANVIL }, block: '1', tx: '0x14' },
];

const p = project(events);

// 1. FoodBarn balance math (ANVIL): fund 10000 -> mark 10000 (9000 food + 1000 fee) -> dispatch.
const anvil = balanceOf(p, ANVIL);
assert.strictEqual(anvil.available, '0');
assert.strictEqual(anvil.foodPool, '0');
assert.strictEqual(anvil.pendingFee, '0');
assert.strictEqual(anvil.lockedKobo, '0'); // no escrow as buyer

// 2. Refund resets all cash-equivalent balances; post-refund funding accumulates fresh.
const alice = balanceOf(p, ALICE);
assert.strictEqual(alice.available, '20000');
assert.strictEqual(alice.refunded, '50000');

// 3. Unknown address -> all-zero (now includes lockedKobo), never undefined.
assert.deepStrictEqual(balanceOf(p, '0xdead'), {
  available: '0',
  foodPool: '0',
  foodOnly: '0',
  pendingFee: '0',
  refunded: '0',
  lockedKobo: '0',
});

// 4. Noise (RoleGranted) is filtered from the feed.
assert.strictEqual(p.activity.some((a) => a.event === 'RoleGranted'), false);

// 5. Activity feed is newest-first.
assert.strictEqual(activityFor(p)[0].event, 'Funded'); // escrow Funded @ block 14
assert.strictEqual(activityFor(p).length, 10); // 11 events - 1 noise

// 6. Address filter isolates FoodBarn events only for an address with no escrow role.
const aliceActivity = activityFor(p, { address: ALICE });
assert.deepStrictEqual(
  aliceActivity.map((a) => a.event),
  ['Funded', 'Refunded', 'Funded'],
);
assert.ok(aliceActivity.every((a) => a.surface === 'foodbarn'));

// 7. Escrow attribution: buyer + seller both see the agreement's events.
const buyerActivity = activityFor(p, { address: BUYER }).map((a) => a.event);
assert.deepStrictEqual(buyerActivity, ['Funded', 'Created']); // newest-first
const sellerActivity = activityFor(p, { address: SELLER }).map((a) => a.event);
assert.deepStrictEqual(sellerActivity, ['Funded', 'Created']);

// 8. Escrow "locked" balance: buyer of a funded agreement has fundedAmount locked.
assert.strictEqual(balanceOf(p, BUYER).lockedKobo, '2200');
assert.strictEqual(balanceOf(p, SELLER).lockedKobo, '0'); // seller never holds "locked"

// 9. Escrow agreement lifecycle aggregates (0xAg has no parties decoded, still tracked).
assert.strictEqual(p.agreements['0xAg'].status, 'funded');
assert.strictEqual(p.agreements['0xAg2'].buyer, BUYER.toLowerCase());
assert.strictEqual(p.agreements['0xAg2'].seller, SELLER.toLowerCase());

console.log('projection: OK (FoodBarn balance + refund reset + escrow attribution + locked balance)');
