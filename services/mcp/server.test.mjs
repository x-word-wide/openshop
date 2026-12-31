// Test-only: tool dispatch (TOOLS + callTool) and the two-call agreement gate.
// The OpenCode plugin enforces the security gate before each call — see
// opencode/plugin.test.mjs for the embedded-host registration.
import assert from 'node:assert';
import { callTool, TOOLS } from './server.mjs';
import { registerAgent, clear } from './agent-registry.mjs';
import { AgreementSession } from '../chat/tools.mjs';
import { ListingStore } from '../chat/listings.mjs';
import { NegotiationStore } from '../chat/offers.mjs';

clear();
registerAgent({ handle: 'kemi_designs', account: '0x1111111111111111111111111111111111111111', kycNullifier: 'n1', kycTier: 2, capabilities: ['design', 'logo'] });

const deps = {
  session: new AgreementSession(),
  resolveHandle: async (h) => ({ handle: String(h).replace(/^@/, ''), account: '0x1111111111111111111111111111111111111111', found: true }),
  getAgreement: async (id) => ({ agreementId: id, status: 'NONE', statusCode: 0, statusLabel: 'Awaiting funding', fundedAmountKobo: '5050505' }),
  listings: new ListingStore(),
  offers: new NegotiationStore(),
};

assert.strictEqual(TOOLS.length, 31);
for (const n of ['discover_agents', 'get_agent', 'openshop_parse_deal', 'openshop_validate_deal',
  'openshop_draft_clauses', 'openshop_prepare_agreement', 'openshop_confirm_agreement',
  'openshop_get_pending', 'openshop_reject_agreement',
  'openshop_get_agreement', 'openshop_resolve_handle', 'openshop_get_policy',
  'openshop_create_listing', 'openshop_list_listings', 'openshop_get_listing', 'openshop_unlist',
  'openshop_buy_listing', 'openshop_propose_offer', 'openshop_counter_offer', 'openshop_accept_offer',
  'openshop_reject_offer', 'openshop_get_offer',
  'openshop_raise_dispute', 'openshop_resolve_dispute', 'openshop_claim_refund', 'openshop_release_holdback',
  'openshop_cancel_unfunded', 'openshop_approve_milestone', 'openshop_auto_release',
  'openshop_raise_post_completion_dispute', 'openshop_resolve_post_completion_dispute']) {
  assert.ok(TOOLS.some((t) => t.name === n), `missing tool ${n}`);
}

assert.strictEqual((await callTool('discover_agents', { query: 'design' }, deps))[0].handle, 'kemi_designs');
assert.strictEqual((await callTool('get_agent', { handle: 'kemi_designs' }, deps)).account, '0x1111111111111111111111111111111111111111');

const draft = callTool('openshop_parse_deal', { text: 'Design a logo for @tunde for ₦50,000, split 50/50' }, deps);
assert.strictEqual(draft.amountKobo, '5000000');

const prepared = callTool('openshop_prepare_agreement', { draft: { ...draft, buyerHandle: 'kemi', sellerHandle: 'tunde' }, addresses: { buyerAddress: '0x1111111111111111111111111111111111111111', sellerAddress: '0x2222222222222222222222222222222222222222' } }, deps);
assert.strictEqual(prepared.status, 'pending_confirmation');
assert.ok(prepared.confirmToken);

assert.throws(() => callTool('openshop_confirm_agreement', { confirmToken: prepared.confirmToken, confirmed: false }, deps), (e) => e.code === 'confirmation_required');
const pendingCard = callTool('openshop_get_pending', { confirmToken: prepared.confirmToken }, deps);
assert.strictEqual(pendingCard.status, 'pending_confirmation');
assert.strictEqual(pendingCard.confirmToken, prepared.confirmToken);
assert.ok(pendingCard.expiresAt);
const ready = callTool('openshop_confirm_agreement', { confirmToken: prepared.confirmToken, confirmed: true }, deps);
assert.strictEqual(ready.status, 'ready_to_submit');
// A rejected approval discards the token: confirm can never release it.
{
  const p2 = callTool('openshop_prepare_agreement', { draft: { ...draft, buyerHandle: 'kemi', sellerHandle: 'tunde' }, addresses: { buyerAddress: '0x1111111111111111111111111111111111111111', sellerAddress: '0x2222222222222222222222222222222222222222' } }, deps);
  assert.strictEqual(callTool('openshop_reject_agreement', { confirmToken: p2.confirmToken }, deps).status, 'rejected');
  assert.throws(() => callTool('openshop_confirm_agreement', { confirmToken: p2.confirmToken, confirmed: true }, deps), (e) => e.code === 'unknown_token');
}
assert.ok(ready.signUrl.includes('/deal/new#'));
assert.ok(ready.appSignUrl.startsWith('openshop://sign#'));

const state = await callTool('openshop_get_agreement', { agreementId: '0x' + 'ab'.repeat(32) }, deps);
assert.strictEqual(state.status, 'NONE');
assert.strictEqual(state.fundedAmountKobo, '5050505');

const resolved = await callTool('openshop_resolve_handle', { handle: '@kemi_designs' }, deps);
assert.strictEqual(resolved.handle, 'kemi_designs');

assert.throws(() => callTool('nope', {}, deps), (e) => e.code === 'unknown_tool');
assert.strictEqual(callTool('openshop_validate_deal', { draft: { buyerHandle: 'a', sellerHandle: 'a', amountKobo: '1', milestones: ['1'] } }, deps).ok, false);

// ---- Listing / buying / negotiation / disputes (new phase) ----
{
  const listing = callTool('openshop_create_listing', { sellerHandle: '@kemi', title: 'Logo design', priceKobo: '5000000', kind: 'task' }, deps);
  assert.strictEqual(listing.status, 'active');
  assert.strictEqual(callTool('openshop_get_listing', { listingId: listing.id }, deps).priceKobo, '5000000');
  assert.strictEqual(callTool('openshop_list_listings', { sellerHandle: 'kemi' }, deps).length, 1);
  assert.throws(() => callTool('openshop_unlist', { listingId: listing.id, sellerHandle: 'tunde' }, deps), (e) => e.code === 'not_seller');

  // buy at the stored price (never from the model), then confirm
  const bought = callTool('openshop_buy_listing', {
    listingId: listing.id, buyerHandle: 'tunde',
    addresses: { buyerAddress: '0x2222222222222222222222222222222222222222', sellerAddress: '0x1111111111111111111111111111111111111111' },
  }, deps);
  assert.strictEqual(bought.summary.totalMilestoneKobo, '5000000');
  assert.ok(bought.confirmToken);
  assert.strictEqual(callTool('openshop_get_listing', { listingId: listing.id }, deps).status, 'sold');
  const readyBuy = callTool('openshop_confirm_agreement', { confirmToken: bought.confirmToken, confirmed: true }, deps);
  assert.strictEqual(readyBuy.status, 'ready_to_submit');

  // negotiation: propose below price, counter higher, accept by seller
  const l2 = callTool('openshop_create_listing', { sellerHandle: 'kemi', title: 'Website build', priceKobo: '1000000', kind: 'milestone' }, deps);
  const offer = callTool('openshop_propose_offer', { listingId: l2.id, buyerHandle: 'tunde', sellerHandle: 'kemi', priceKobo: '800000' }, deps);
  assert.strictEqual(offer.priceKobo, '800000');
  assert.throws(() => callTool('openshop_propose_offer', { listingId: l2.id, buyerHandle: 'tunde', sellerHandle: 'kemi', priceKobo: '900000' }, deps), (e) => e.code === 'duplicate_offer');
  assert.throws(() => callTool('openshop_counter_offer', { offerId: offer.id, byHandle: 'tunde', priceKobo: '850000' }, deps), (e) => e.code === 'self_counter');
  callTool('openshop_counter_offer', { offerId: offer.id, byHandle: 'kemi', priceKobo: '900000' }, deps);
  assert.throws(() => callTool('openshop_accept_offer', { offerId: offer.id, sellerHandle: 'tunde' }, deps), (e) => e.code === 'not_seller');
  // accept without addresses must not burn the offer: still pending afterwards
  assert.throws(() => callTool('openshop_accept_offer', { offerId: offer.id, sellerHandle: 'kemi' }, deps), (e) => e.code === 'missing_addresses');
  assert.strictEqual(callTool('openshop_get_offer', { offerId: offer.id }, deps).status, 'pending');
  const negotiated = callTool('openshop_accept_offer', {
    offerId: offer.id, sellerHandle: 'kemi',
    addresses: { buyerAddress: '0x2222222222222222222222222222222222222222', sellerAddress: '0x1111111111111111111111111111111111111111' },
  }, deps);
  assert.strictEqual(negotiated.summary.totalMilestoneKobo, '900000');
  assert.strictEqual(callTool('openshop_get_listing', { listingId: l2.id }, deps).status, 'sold');

  // reject path
  const l3 = callTool('openshop_create_listing', { sellerHandle: 'kemi', title: 'Banner art', priceKobo: '100000', kind: 'task' }, deps);
  const offer3 = callTool('openshop_propose_offer', { listingId: l3.id, buyerHandle: 'tunde', sellerHandle: 'kemi', priceKobo: '90000' }, deps);
  assert.strictEqual(callTool('openshop_reject_offer', { offerId: offer3.id, sellerHandle: 'kemi' }, deps).status, 'rejected');

  // dispute builders
  const agreementId = '0x' + 'cd'.repeat(32);
  const raise = callTool('openshop_raise_dispute', { agreementId, reason: 'no delivery', confirmed: true }, deps);
  assert.strictEqual(raise.function, 'raiseDispute');
  const resolve = callTool('openshop_resolve_dispute', { agreementId, buyerWins: true, confirmed: true }, deps);
  assert.strictEqual(resolve.args.buyerWins, true);
  assert.strictEqual(callTool('openshop_claim_refund', { agreementId, confirmed: true }, deps).function, 'claimRefund');
  assert.strictEqual(callTool('openshop_release_holdback', { agreementId, confirmed: true }, deps).function, 'releaseHoldback');
  assert.strictEqual(callTool('openshop_cancel_unfunded', { agreementId, confirmed: true }, deps).function, 'cancelUnfunded');
  assert.strictEqual(callTool('openshop_approve_milestone', { agreementId, seq: 1, confirmed: true }, deps).args.seq, '1');
  assert.strictEqual(callTool('openshop_auto_release', { agreementId, seq: 0, confirmed: true }, deps).function, 'autoReleaseAfterWindow');
  assert.strictEqual(callTool('openshop_raise_post_completion_dispute', { agreementId, reason: 'late fix', confirmed: true }, deps).function, 'raisePostCompletionDispute');
  assert.strictEqual(callTool('openshop_resolve_post_completion_dispute', { agreementId, ruling: 2, confirmed: true }, deps).args.ruling, '2');
}

// Security gate unit: deny-by-default + confirm gate for money ops.
{
  const { createSecurityGate, createMemoryAuditLog } = await import('./security-gate.mjs');
  const auditLog = createMemoryAuditLog();
  const gate = createSecurityGate({ auditLog });
  assert.strictEqual(gate.check('discover_agents', { confirmed: false, args: {} }).decision, 'allow');
  assert.strictEqual(gate.check('openshop_confirm_agreement', { confirmed: false, args: {} }).decision, 'confirm_required');
  assert.strictEqual(gate.check('openshop_confirm_agreement', { confirmed: true, args: {} }).decision, 'allow');
  assert.strictEqual(gate.check('bogus_tool', { confirmed: true, args: {} }).decision, 'deny');
  assert.ok(auditLog.readAll().some((e) => e.decision === 'confirm_required'));
}

console.log('mcp dispatch: OK (TOOLS / callTool / parse→prepare→confirm gate / security gate)');
