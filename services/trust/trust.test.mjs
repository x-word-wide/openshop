// Test-only: trust engine — deal aggregation, dimension scoring, EMA smoothing, gates.
import assert from 'node:assert';
import {
  computeTrust,
  computeAllTrust,
  trustGates,
  dealsFor,
  smoothScore,
  completionRate,
  disputeRate,
  responsiveness,
  volumeScore,
  WEIGHTS,
  GATES,
} from './trust.mjs';

const BUYER = '0x1111111111111111111111111111111111111111';
const SELLER = '0x2222222222222222222222222222222222222222';
const OTHER = '0x3333333333333333333333333333333333333333';

// Helper: build a normalized escrow event.
function ev(event, args, block, tx = '0xtx') {
  return { surface: 'escrow', event, args, block: String(block), tx, logIndex: '0' };
}

// Helper: a full deal lifecycle (created → funded → [disputed → resolved] → released).
function deal(id, buyer, seller, { disputed = false, buyerWins = false, startBlock = 100 } = {}) {
  const events = [
    ev('Created', { agreementId: id, fundedAmount: '100000', fee: '1000', buyer, seller }, startBlock),
    ev('Funded', { agreementId: id, receiptNonce: '0x1', amount: '100000' }, startBlock + 1),
  ];
  let b = startBlock + 2;
  if (disputed) {
    events.push(ev('Disputed', { agreementId: id, assertionId: '0xassert' }, b));
    b += 50; // 50 blocks ≈ 10 min on Base
    events.push(ev('Resolved', { agreementId: id, buyerWins }, b));
    b += 1;
  }
  events.push(ev('MilestoneReleased', { agreementId: id, seq: '0', amount: '100000' }, b));
  return events;
}

// 1. Weights sum to 1.
{
  const sum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, `weights must sum to 1, got ${sum}`);
  console.log('✓ weights sum to 1');
}

// 2. New address (no deals) → neutral prior (50), not eligible for instant checkout.
{
  const profile = computeTrust([], BUYER, 'buyer');
  assert.strictEqual(profile.overall, 50);
  assert.strictEqual(profile.deals, 0);
  const gates = trustGates(profile);
  assert.strictEqual(gates.instantCheckout, false);
  assert.strictEqual(gates.depositMultiplierBps, 10000); // 1.0x deposit
  console.log('✓ new address → neutral prior, no instant checkout');
}

// 3. Seller with 10 clean settled deals → high score, instant checkout eligible.
{
  const events = [];
  for (let i = 0; i < 10; i++) {
    events.push(...deal(`0xag${i}`, BUYER, SELLER, { startBlock: 100 + i * 200 }));
  }
  const profile = computeTrust(events, SELLER, 'seller');
  assert.strictEqual(profile.settledDeals, 10);
  assert.strictEqual(profile.disputedDeals, 0);
  assert.ok(profile.overall >= GATES.instantCheckoutMinScore, `expected score >= ${GATES.instantCheckoutMinScore}, got ${profile.overall}`);
  const gates = trustGates(profile);
  assert.strictEqual(gates.instantCheckout, true);
  assert.strictEqual(gates.depositMultiplierBps, 0); // trusted → no deposit
  console.log('✓ 10 clean deals → high score, instant checkout, no deposit');
}

// 4. Seller with many disputes → lower score, no instant checkout.
{
  const events = [];
  for (let i = 0; i < 10; i++) {
    // Half disputed and lost (buyerWins = true → seller loses).
    events.push(...deal(`0xag${i}`, BUYER, SELLER, { disputed: true, buyerWins: true, startBlock: 100 + i * 200 }));
  }
  const profile = computeTrust(events, SELLER, 'seller');
  assert.strictEqual(profile.disputedDeals, 10);
  assert.ok(profile.overall < GATES.instantCheckoutMinScore, `expected score < ${GATES.instantCheckoutMinScore}, got ${profile.overall}`);
  const gates = trustGates(profile);
  assert.strictEqual(gates.instantCheckout, false);
  console.log('✓ 10 disputed+lost deals → low score, no instant checkout');
}

// 5. Buyer perspective: buyerWins disputes count as buyer wins.
{
  const events = [];
  for (let i = 0; i < 6; i++) {
    events.push(...deal(`0xag${i}`, BUYER, SELLER, { disputed: true, buyerWins: true, startBlock: 100 + i * 200 }));
  }
  const buyerProfile = computeTrust(events, BUYER, 'buyer');
  assert.strictEqual(buyerProfile.settledDeals, 6); // buyer won all disputes → settled for buyer
  const sellerProfile = computeTrust(events, SELLER, 'seller');
  assert.strictEqual(sellerProfile.refundedDeals, 6); // seller lost all
  console.log('✓ buyerWins → buyer settled, seller refunded');
}

// 6. dealsFor attributes events to the right party and ignores unrelated addresses.
{
  const events = deal('0xag1', BUYER, SELLER);
  const sellerDeals = dealsFor(events, SELLER, 'seller');
  const buyerDeals = dealsFor(events, BUYER, 'buyer');
  const otherDeals = dealsFor(events, OTHER, 'seller');
  assert.strictEqual(sellerDeals.length, 1);
  assert.strictEqual(buyerDeals.length, 1);
  assert.strictEqual(otherDeals.length, 0); // unrelated address → no deals
  assert.strictEqual(sellerDeals[0].role, 'seller');
  assert.strictEqual(buyerDeals[0].role, 'buyer');
  console.log('✓ dealsFor attributes correctly, ignores unrelated');
}

// 7. dealsFor ignores the wrong role (seller asking for buyer's deals).
{
  const events = deal('0xag1', BUYER, SELLER);
  const wrongRole = dealsFor(events, SELLER, 'buyer');
  assert.strictEqual(wrongRole.length, 0);
  console.log('✓ dealsFor respects role filter');
}

// 8. smoothScore: neutral prior with no deals; EMA moves toward recent outcomes.
{
  assert.strictEqual(smoothScore([]), 50);
  // All clean deals → EMA converges toward 100.
  const clean = Array.from({ length: 20 }, () => ({ outcome: 'settled', disputed: false }));
  const high = smoothScore(clean);
  assert.ok(high > 90, `expected > 90 for 20 clean deals, got ${high}`);
  // All lost deals → EMA converges toward 20.
  const lost = Array.from({ length: 20 }, () => ({ outcome: 'refunded', disputed: true }));
  const low = smoothScore(lost);
  assert.ok(low < 30, `expected < 30 for 20 lost deals, got ${low}`);
  console.log('✓ smoothScore: neutral prior, EMA converges correctly');
}

// 9. completionRate: 100% for all-settled, 0% for all-refunded, 50% neutral for none.
{
  const settled = Array.from({ length: 5 }, () => ({ outcome: 'settled' }));
  const refunded = Array.from({ length: 5 }, () => ({ outcome: 'refunded' }));
  const mixed = [...settled, ...refunded];
  assert.strictEqual(completionRate(settled), 100);
  assert.strictEqual(completionRate(refunded), 0);
  assert.strictEqual(completionRate(mixed), 50);
  assert.strictEqual(completionRate([]), 50); // neutral prior
  console.log('✓ completionRate correct');
}

// 10. disputeRate: 100 for no disputes, 0 for all disputed.
{
  const clean = Array.from({ length: 5 }, () => ({ disputed: false }));
  const dirty = Array.from({ length: 5 }, () => ({ disputed: true }));
  assert.strictEqual(disputeRate(clean), 100);
  assert.strictEqual(disputeRate(dirty), 0);
  assert.strictEqual(disputeRate([]), 50);
  console.log('✓ disputeRate correct');
}

// 11. responsiveness: fast disputes score high, slow score low, none → neutral.
{
  const fast = [{ disputeResolutionSec: 12 * 10 }]; // 10 blocks ≈ fast
  const slow = [{ disputeResolutionSec: 12 * 700 }]; // 700 blocks ≈ slow
  assert.ok(responsiveness(fast) > 90, `expected fast > 90, got ${responsiveness(fast)}`);
  assert.ok(responsiveness(slow) < 20, `expected slow < 20, got ${responsiveness(slow)}`);
  assert.strictEqual(responsiveness([]), 50);
  console.log('✓ responsiveness correct');
}

// 12. volumeScore: neutral prior (50) for no deals, monotonic increasing, capped at 100.
{
  assert.strictEqual(volumeScore([]), 50); // neutral prior
  let prev = -1;
  for (let n = 1; n <= 200; n++) {
    const s = volumeScore(Array.from({ length: n }, (_, i) => ({ id: i })));
    assert.ok(s >= prev, `volumeScore must be monotonic, failed at n=${n}`);
    assert.ok(s <= 100, `volumeScore must cap at 100, got ${s} at n=${n}`);
    prev = s;
  }
  console.log('✓ volumeScore neutral prior, monotonic and capped');
}

// 13. computeAllTrust scores both roles for every party.
{
  const events = deal('0xag1', BUYER, SELLER);
  const all = computeAllTrust(events);
  assert.ok(all[BUYER.toLowerCase()], 'buyer present');
  assert.ok(all[SELLER.toLowerCase()], 'seller present');
  assert.ok(all[BUYER.toLowerCase()].buyer, 'buyer profile exists');
  assert.ok(all[SELLER.toLowerCase()].seller, 'seller profile exists');
  assert.ok(!all[OTHER.toLowerCase()], 'unrelated address absent');
  console.log('✓ computeAllTrust scores both roles');
}

// 14. Deposit multiplier bands.
{
  const high = { overall: 85, deals: 10 };
  const mid = { overall: 65, deals: 10 };
  const low = { overall: 30, deals: 10 };
  assert.strictEqual(trustGates(high).depositMultiplierBps, 0);
  assert.strictEqual(trustGates(mid).depositMultiplierBps, 5000);
  assert.strictEqual(trustGates(low).depositMultiplierBps, 10000);
  console.log('✓ deposit multiplier bands correct');
}

// 15. Determinism: same events → same profile.
{
  const events = deal('0xag1', BUYER, SELLER, { disputed: true, buyerWins: false });
  const a = computeTrust(events, SELLER, 'seller');
  const b = computeTrust(events, SELLER, 'seller');
  assert.deepStrictEqual(a, b);
  console.log('✓ deterministic');
}

console.log('\nAll trust tests passed.');
