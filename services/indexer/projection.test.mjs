// Test-only: wallet projection — FoodBarn balance math + escrow attribution + locked balance.
import assert from 'node:assert';
import { project, balanceOf, activityFor, vendorSummary } from './projection.mjs';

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

// --- vendorSummary (BuyChat 3.0 plan P2 §6) ---------------------------------------
// Separate fixture: one fully-settled deal for SELLER, one funded deal, one deal
// where SELLER is the buyer (must not count as vendor revenue).
const vendorEvents = [
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xV1', fundedAmount: '5000', fee: '100', buyer: BUYER, seller: SELLER }, block: '20', tx: '0x20' },
  { surface: 'escrow', event: 'Funded', args: { agreementId: '0xV1', receiptNonce: '0x1', amount: '5000' }, block: '20', tx: '0x21' },
  { surface: 'escrow', event: 'MilestoneReleased', args: { agreementId: '0xV1', amount: '5000' }, block: '21', tx: '0x22' },
  { surface: 'escrow', event: 'Resolved', args: { agreementId: '0xV1', buyerWins: false }, block: '21', tx: '0x23' },
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xV2', fundedAmount: '3000', fee: '100', buyer: BUYER, seller: SELLER }, block: '22', tx: '0x24' },
  { surface: 'escrow', event: 'Funded', args: { agreementId: '0xV2', receiptNonce: '0x2', amount: '3000' }, block: '22', tx: '0x25' },
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xV3', fundedAmount: '7000', fee: '100', buyer: SELLER, seller: BUYER }, block: '23', tx: '0x26' },
  { surface: 'escrow', event: 'Funded', args: { agreementId: '0xV3', receiptNonce: '0x3', amount: '7000' }, block: '23', tx: '0x27' },
];
const vp = project(vendorEvents);

// 10. Vendor summary counts only deals where the address is the seller.
const vendor = vendorSummary(vp, SELLER);
assert.strictEqual(vendor.orders, 2); // 0xV1 + 0xV2 (0xV3 has SELLER as buyer)
assert.strictEqual(vendor.revenueKobo, '5000'); // only 0xV1 released
assert.strictEqual(vendor.fundedKobo, '8000'); // 5000 + 3000
assert.deepStrictEqual(vendor.byStatus, { none: 0, funded: 1, disputed: 0, 'resolved-buyer': 0, 'resolved-seller': 1 });
assert.deepStrictEqual(
  vendor.deals.map((d) => d.agreementId),
  ['0xV2', '0xV1'], // newest-created first
);
assert.strictEqual(vendor.deals[0].status, 'funded');
assert.strictEqual(vendor.deals[1].status, 'resolved-seller');

// 11. Unknown address -> zeroed summary, never undefined.
const noVendor = vendorSummary(vp, '0xdead');
assert.strictEqual(noVendor.orders, 0);
assert.strictEqual(noVendor.revenueKobo, '0');
assert.strictEqual(noVendor.fundedKobo, '0');
assert.deepStrictEqual(noVendor.deals, []);

// 12. Buyer-side deals never leak into the seller's revenue.
const buyerVendor = vendorSummary(vp, BUYER);
assert.strictEqual(buyerVendor.orders, 1); // 0xV3 only
assert.strictEqual(buyerVendor.revenueKobo, '0'); // nothing released on 0xV3

// 13. Anti-stuck escrow projections: buyer-wins refund path, order sensitivity, cancellation.
const refundBase = [
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xAgR', fundedAmount: '10000', fee: '100', buyer: BUYER, seller: SELLER }, block: '30', tx: '0x30' },
  { surface: 'escrow', event: 'Funded', args: { agreementId: '0xAgR', receiptNonce: '0x9', amount: '10000' }, block: '30', tx: '0x31' },
  { surface: 'escrow', event: 'Disputed', args: { agreementId: '0xAgR', assertionId: '0xa1' }, block: '31', tx: '0x32' },
  { surface: 'escrow', event: 'Resolved', args: { agreementId: '0xAgR', buyerWins: true }, block: '32', tx: '0x33' },
  { surface: 'escrow', event: 'RefundDue', args: { agreementId: '0xAgR', amount: '10000' }, block: '32', tx: '0x33' },
];
const rp = project(refundBase);
assert.strictEqual(rp.agreements['0xAgR'].status, 'refund-due');
assert.strictEqual(rp.agreements['0xAgR'].refundable, '10000');

const claimed = project([...refundBase, { surface: 'escrow', event: 'RefundClaimed', args: { agreementId: '0xAgR', buyer: BUYER, amount: '10000' }, block: '33', tx: '0x34' }]);
assert.strictEqual(claimed.agreements['0xAgR'].status, 'refunded');
assert.strictEqual(claimed.agreements['0xAgR'].refunded, '10000');
assert.strictEqual('refundable' in claimed.agreements['0xAgR'], false);

// Out-of-order safety: a Resolved log must not clobber an already-applied RefundDue.
const reordered = project([refundBase[0], refundBase[1], refundBase[2], refundBase[4], refundBase[3]]);
assert.strictEqual(reordered.agreements['0xAgR'].status, 'refund-due');

const cancelled = project([
  { surface: 'escrow', event: 'Created', args: { agreementId: '0xAgC', fundedAmount: '1000', fee: '10', buyer: BUYER, seller: SELLER }, block: '40', tx: '0x40' },
  { surface: 'escrow', event: 'Cancelled', args: { agreementId: '0xAgC', by: BUYER }, block: '41', tx: '0x41' },
]);
assert.strictEqual(cancelled.agreements['0xAgC'].status, 'cancelled');

console.log('projection: OK (FoodBarn balance + refund reset + escrow attribution + locked balance + vendor summary + anti-stuck refund/cancel)');
