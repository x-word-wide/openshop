// Test-only: natural-language → Agreement parser.
import assert from 'node:assert';
import { parseDeal } from './agent.mjs';

// 1. full deal: handles, ₦ amount, 50/50 split
const d1 = parseDeal('I need @kemi to design a logo for @tunde for ₦50,000, split 50/50');
assert.strictEqual(d1.buyerHandle, 'kemi');
assert.strictEqual(d1.sellerHandle, 'tunde');
assert.strictEqual(d1.amountKobo, 5_000_000); // ₦50,000
assert.deepStrictEqual(d1.milestones, [2_500_000, 2_500_000]);

// 2. percentage split + explicit fee
const d2 = parseDeal('Build the site for ₦100k, 30% 30% 40%, 2% fee');
assert.strictEqual(d2.amountKobo, 10_000_000); // ₦100k
assert.deepStrictEqual(d2.milestones, [3_000_000, 3_000_000, 4_000_000]);
assert.strictEqual(d2.feeBps, 200);

// 3. NGN wording + single milestone (default fee)
const d3 = parseDeal('Deliver 200 units for 25000 naira');
assert.strictEqual(d3.amountKobo, 2_500_000);
assert.deepStrictEqual(d3.milestones, [2_500_000]);
assert.strictEqual(d3.feeBps, 100);

// 4. no amount -> amountKobo null, no milestones
const d4 = parseDeal('hi there');
assert.strictEqual(d4.amountKobo, null);
assert.deepStrictEqual(d4.milestones, []);

console.log('chat agent: OK (amount/milestones/fee/handles extracted, kobo integer)');
