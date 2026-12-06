// Tests for the BYO-AI agreement tools: parse → validate → prepare → confirm, plus the
// two-call gate, single-use tokens, expiry and clause templates. No network.
import assert from 'node:assert';
import {
  parseDealDraft,
  normalizeDraft,
  validateDraft,
  draftClauses,
  termsHashOf,
  buildCreateAgreementRequest,
  AgreementSession,
  ToolError,
} from '../chat/tools.mjs';
import { decodeSignPayload } from '../chat/link.mjs';

const BUYER = '0x1111111111111111111111111111111111111111';
const SELLER = '0x2222222222222222222222222222222222222222';

// 1. parse — sample deal
const parsed = parseDealDraft({ text: 'I need @kemi to design a logo for @tunde for ₦50,000, split 50/50' });
assert.strictEqual(parsed.buyerHandle, 'kemi');
assert.strictEqual(parsed.sellerHandle, 'tunde');
assert.strictEqual(parsed.amountKobo, '5000000');
assert.deepStrictEqual(parsed.milestones, ['2500000', '2500000']);
assert.strictEqual(parsed.feeBps, 100);
assert.strictEqual(parsed.kind, 'milestone');

// 2. validate — valid draft, exact kobo sum, fee math mirrors EscrowVault
const check = validateDraft({ ...parsed, buyerAddress: BUYER, sellerAddress: SELLER });
assert.strictEqual(check.ok, true, JSON.stringify(check.errors));
assert.strictEqual(check.derived.totalMilestoneKobo, '5000000');
assert.strictEqual(check.derived.feeKobo, '50505'); // 5,000,000 * 100 / 9,900 floored
assert.strictEqual(check.derived.fundedAmountKobo, '5050505');
assert.strictEqual(check.derived.disputeWindowSeconds, String(7 * 86400));

// 3. validate — milestone sum mismatch is rejected
const badSum = validateDraft({ ...parsed, milestones: ['1000000', '1000000'] });
assert.strictEqual(badSum.ok, false);
assert.ok(badSum.errors.some((e) => e.code === 'milestone_sum'));

// 4. validate — same party, missing handle, zero amount, high fee
assert.ok(validateDraft({ ...parsed, sellerHandle: 'kemi' }).errors.some((e) => e.code === 'same_party'));
assert.ok(validateDraft({ ...parsed, sellerHandle: null }).errors.some((e) => e.code === 'missing_handle'));
assert.ok(validateDraft({ ...parsed, amountKobo: '0', milestones: ['0'] }).errors.some((e) => e.code === 'zero_amount'));
assert.ok(validateDraft({ ...parsed, feeBps: 3000 }).errors.some((e) => e.code === 'fee_too_high'));
assert.ok(validateDraft({ ...parsed, feeBps: 700 }).warnings.some((w) => w.code === 'high_fee'));

// 5. normalize — accepts model-shaped milestones as objects
const normalized = normalizeDraft({ ...parsed, milestones: [{ amountKobo: '2500000' }, { amount: '2500000' }] });
assert.deepStrictEqual(normalized.milestones, ['2500000', '2500000']);

// 6. clauses — every deal kind has a kind-specific clause + disclaimer
const KIND_CLAUSE = {
  sale: 'delivery',
  milestone: 'milestones',
  rental: 'rental',
  swap: 'swap',
  task: 'task',
  subscription: 'subscription',
};
for (const [kind, clauseId] of Object.entries(KIND_CLAUSE)) {
  const c = draftClauses({ kind, facts: { note: 'x' } });
  assert.strictEqual(c.kind, kind);
  assert.ok(c.clauses.some((x) => x.id === clauseId), `${kind} clause missing`);
  assert.ok(c.disclaimer.length > 0);
}

// 7. terms hash is deterministic and order-independent
const other = { ...parsed, buyerAddress: BUYER, sellerAddress: SELLER };
assert.strictEqual(termsHashOf(other), termsHashOf({ ...other }));
assert.notStrictEqual(termsHashOf(other), termsHashOf({ ...other, feeBps: 200 }));
assert.match(termsHashOf(other), /^0x[0-9a-f]{64}$/);

// 8. prepare requires addresses
assert.throws(
  () => buildCreateAgreementRequest(normalizeDraft(parsed), {}),
  (e) => e instanceof ToolError && e.code === 'missing_addresses',
);

// 9. two-call confirm gate — prepare returns a token, never a tx; confirm needs truth
let clock = 1_000;
const session = new AgreementSession({ ttlMs: 5_000, now: () => clock });
const prep = session.prepare({
  draft: check.normalized,
  addresses: { buyerAddress: BUYER, sellerAddress: SELLER },
  preparedBy: 'kemi_designs',
});
assert.strictEqual(prep.status, 'pending_confirmation');
assert.match(prep.confirmToken, /^[0-9a-f]{48}$/);
assert.strictEqual(prep.summary.fundedAmountKobo, '5050505');
assert.strictEqual(prep.request.args.feeBps, 100);
assert.strictEqual(prep.request.args.milestones[0].amount, '2500000');

// signUrl carries the verified request + canonical draft for the wallet handoff
assert.ok(prep.signUrl.includes('/deal/new#'), 'signUrl must point at the sign page');
assert.ok(prep.appSignUrl.startsWith('openshop://sign#'), 'appSignUrl must use the mobile scheme');
const link = decodeSignPayload(prep.signUrl.split('#')[1]);
const appLink = decodeSignPayload(prep.appSignUrl.split('#')[1]);
assert.strictEqual(appLink.request.termsHash, link.request.termsHash);
assert.strictEqual(link.request.termsHash, prep.request.termsHash);
assert.strictEqual(link.draft.buyerAddress.toLowerCase(), BUYER);
assert.strictEqual(link.summary.fundedAmountKobo, '5050505');
// The web sign page recomputes exactly this hash from the linked draft.
assert.strictEqual(termsHashOf(link.draft), link.request.termsHash);
assert.deepStrictEqual(link.request.args.milestones.map((m) => m.amount), link.draft.milestones);
assert.strictEqual(String(link.request.args.disputeWindowSeconds), String(link.draft.disputeWindowDays * 86_400));

// confirm without explicit human truth is rejected but does not consume the token
assert.throws(
  () => session.confirm(prep.confirmToken, { confirmed: false }),
  (e) => e instanceof ToolError && e.code === 'confirmation_required',
);
const ready = session.confirm(prep.confirmToken, { confirmed: true });
assert.strictEqual(ready.status, 'ready_to_submit');
assert.strictEqual(ready.request.termsHash, prep.request.termsHash);
assert.ok(ready.signUrl.includes('/deal/new#'));
assert.ok(ready.appSignUrl.startsWith('openshop://sign#'));
assert.strictEqual(decodeSignPayload(ready.signUrl.split('#')[1]).request.termsHash, prep.request.termsHash);
assert.strictEqual(decodeSignPayload(ready.appSignUrl.split('#')[1]).request.termsHash, prep.request.termsHash);

// token is single-use
assert.throws(
  () => session.confirm(prep.confirmToken, { confirmed: true }),
  (e) => e instanceof ToolError && e.code === 'unknown_token',
);

// confirm cannot change the approved terms (extra args are ignored)
const bound = new AgreementSession();
const bp = bound.prepare({ draft: check.normalized, addresses: { buyerAddress: BUYER, sellerAddress: SELLER } });
const boundReady = bound.confirm(bp.confirmToken, {
  confirmed: true,
  buyerAddress: '0x3333333333333333333333333333333333333333',
  sellerAddress: '0x4444444444444444444444444444444444444444',
});
assert.strictEqual(boundReady.request.args.buyer.toLowerCase(), BUYER);
assert.strictEqual(boundReady.request.args.seller.toLowerCase(), SELLER);

// 10. expired token is rejected
const short = new AgreementSession({ ttlMs: 100, now: () => clock });
const p2 = short.prepare({ draft: check.normalized, addresses: { buyerAddress: BUYER, sellerAddress: SELLER } });
clock += 1_000;
assert.throws(
  () => short.confirm(p2.confirmToken, { confirmed: true }),
  (e) => e instanceof ToolError && e.code === 'expired_token',
);

// 11. invalid draft cannot be prepared
assert.throws(
  () => new AgreementSession().prepare({ draft: { ...parsed, milestones: ['1'] } }),
  (e) => e instanceof ToolError && e.code === 'invalid_draft',
);

// 12. invalid addresses are rejected as a tool error
assert.throws(
  () => new AgreementSession().prepare({ draft: check.normalized, addresses: { sellerAddress: '0xnope' } }),
  (e) => e instanceof ToolError && e.code === 'invalid_address',
);

console.log('chat tools: OK (parse/validate/clauses/hash + two-call gate, single-use, expiry)');
