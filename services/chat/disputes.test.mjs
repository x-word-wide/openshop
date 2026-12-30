// Dispute request builders — sign-ready EscrowVault calls.
import assert from 'node:assert';
import {
  buildRaiseDisputeRequest,
  buildResolveDisputeRequest,
  buildClaimRefundRequest,
  buildReleaseHoldbackRequest,
  buildCancelUnfundedRequest,
  buildApproveMilestoneRequest,
  buildAutoReleaseRequest,
  buildRaisePostCompletionDisputeRequest,
  buildResolvePostCompletionDisputeRequest,
  reasonHashOf,
} from './disputes.mjs';
import { escrowAddress } from './tools.mjs';

const id = '0x' + 'ab'.repeat(32);

const raise = buildRaiseDisputeRequest({ agreementId: id, reason: 'seller never delivered' });
assert.strictEqual(raise.contract, escrowAddress());
assert.strictEqual(raise.function, 'raiseDispute');
assert.strictEqual(raise.args.agreementId, id);
assert.strictEqual(raise.args.reasonHash, reasonHashOf('seller never delivered'));
assert.notStrictEqual(raise.args.reasonHash, reasonHashOf('different reason'));
assert.throws(() => buildRaiseDisputeRequest({ agreementId: '0x1234', reason: 'x' }), (e) => e.code === 'invalid_agreement_id');

assert.strictEqual(buildResolveDisputeRequest({ agreementId: id, buyerWins: true }).args.buyerWins, true);
assert.strictEqual(buildResolveDisputeRequest({ agreementId: id, buyerWins: 'yes' }).args.buyerWins, false);
assert.strictEqual(buildClaimRefundRequest({ agreementId: id }).function, 'claimRefund');
assert.strictEqual(buildReleaseHoldbackRequest({ agreementId: id }).function, 'releaseHoldback');
assert.strictEqual(buildCancelUnfundedRequest({ agreementId: id }).function, 'cancelUnfunded');

const approve = buildApproveMilestoneRequest({ agreementId: id, seq: 2, proof: '0xdead' });
assert.strictEqual(approve.function, 'approveMilestone');
assert.deepStrictEqual(approve.args, { agreementId: id, seq: '2', proof: '0xdead' });
assert.throws(() => buildApproveMilestoneRequest({ agreementId: id, seq: -1 }), (e) => e.code === 'invalid_seq');
assert.throws(() => buildApproveMilestoneRequest({ agreementId: id, seq: 1.5 }), (e) => e.code === 'invalid_seq');
assert.strictEqual(buildApproveMilestoneRequest({ agreementId: id, seq: 0 }).args.proof, '0x');

assert.strictEqual(buildAutoReleaseRequest({ agreementId: id, seq: 1 }).function, 'autoReleaseAfterWindow');
assert.strictEqual(buildRaisePostCompletionDisputeRequest({ agreementId: id, reason: 'bad' }).function, 'raisePostCompletionDispute');

const post = buildResolvePostCompletionDisputeRequest({ agreementId: id, ruling: 1 });
assert.strictEqual(post.args.ruling, '1');
assert.throws(() => buildResolvePostCompletionDisputeRequest({ agreementId: id, ruling: 3 }), (e) => e.code === 'invalid_ruling');
assert.throws(() => buildResolvePostCompletionDisputeRequest({ agreementId: id, ruling: 'x' }), (e) => e.code === 'invalid_ruling');

console.log('disputes.test.mjs OK');
