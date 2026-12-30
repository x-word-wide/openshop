// OpenShop dispute actions — deterministic, sign-ready request builders.
//
// Each builder returns the exact EscrowVault call the user's own wallet signs.
// These builders never hold keys and never send a transaction; the security
// gate requires confirmed:true before any of them runs (money class).
//
// Anti-cheat (enforced here, not by the model):
//   - agreementId must be a 0x-prefixed 32-byte hash.
//   - reason is hashed with keccak256, so a dispute binds to a reason text.
//   - resolveDispute takes a boolean buyerWins; post-completion takes a
//     ruling uint8 in {0, 1, 2} (contract convention).
//   - approveMilestone seq is a non-negative integer (range checked on-chain).

import { keccak256, toHex } from 'viem';
import { ToolError, escrowAddress } from './tools.mjs';

function validAgreementId(id) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(id ?? ''))) {
    throw new ToolError('invalid_agreement_id', 'agreementId must be a 0x-prefixed 32-byte hash', { agreementId: id });
  }
  return id;
}

export function reasonHashOf(reason) {
  return keccak256(toHex(String(reason ?? '')));
}

function base(name) {
  return { contract: escrowAddress(), function: name };
}

export function buildRaiseDisputeRequest({ agreementId, reason } = {}) {
  return {
    ...base('raiseDispute'),
    signature: 'raiseDispute(bytes32,bytes32)',
    args: { agreementId: validAgreementId(agreementId), reasonHash: reasonHashOf(reason) },
    note: 'Sign with the buyer or seller wallet. Returns the UMA assertion id; resolution only via assertionResolvedCallback.',
  };
}

export function buildResolveDisputeRequest({ agreementId, buyerWins } = {}) {
  return {
    ...base('resolveDispute'),
    signature: 'resolveDispute(bytes32,bool)',
    args: { agreementId: validAgreementId(agreementId), buyerWins: buyerWins === true },
    note: 'Only the UMA oracle callback may resolve — a direct call reverts.',
  };
}

export function buildClaimRefundRequest({ agreementId } = {}) {
  return {
    ...base('claimRefund'),
    signature: 'claimRefund(bytes32)',
    args: { agreementId: validAgreementId(agreementId) },
    note: 'Permissionless relay: emits the refund owed to the buyer after a buyer-wins dispute. Second call reverts.',
  };
}

export function buildReleaseHoldbackRequest({ agreementId } = {}) {
  return {
    ...base('releaseHoldback'),
    signature: 'releaseHoldback(bytes32)',
    args: { agreementId: validAgreementId(agreementId) },
    note: 'Releases the post-completion holdback once the window passes; dispute bond refunded/forfeited by ruling.',
  };
}

export function buildCancelUnfundedRequest({ agreementId } = {}) {
  return {
    ...base('cancelUnfunded'),
    signature: 'cancelUnfunded(bytes32)',
    args: { agreementId: validAgreementId(agreementId) },
    note: 'Sweeps a created-but-never-funded agreement past unfundedTtl. Terminal CANCELLED; a late credit cannot revive it.',
  };
}

export function buildApproveMilestoneRequest({ agreementId, seq, proof } = {}) {
  const n = typeof seq === 'number' ? seq : Number(String(seq ?? '').trim());
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new ToolError('invalid_seq', 'seq must be a non-negative integer', { field: 'seq' });
  }
  return {
    ...base('approveMilestone'),
    signature: 'approveMilestone(bytes32,uint256,bytes)',
    args: { agreementId: validAgreementId(agreementId), seq: String(n), proof: proof ?? '0x' },
    note: 'Buyer or policy agent only, and the proof hash must match the milestone proofHash exactly.',
  };
}

export function buildAutoReleaseRequest({ agreementId, seq } = {}) {
  const n = typeof seq === 'number' ? seq : Number(String(seq ?? '').trim());
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new ToolError('invalid_seq', 'seq must be a non-negative integer', { field: 'seq' });
  }
  return {
    ...base('autoReleaseAfterWindow'),
    signature: 'autoReleaseAfterWindow(bytes32,uint256)',
    args: { agreementId: validAgreementId(agreementId), seq: String(n) },
    note: 'Permissionless keeper call — only works after autoReleaseAt passes.',
  };
}

export function buildRaisePostCompletionDisputeRequest({ agreementId, reason } = {}) {
  return {
    ...base('raisePostCompletionDispute'),
    signature: 'raisePostCompletionDispute(bytes32,bytes32)',
    args: { agreementId: validAgreementId(agreementId), reasonHash: reasonHashOf(reason) },
    note: 'Raised against the post-completion holdback only; the main amount is already released.',
  };
}

export function buildResolvePostCompletionDisputeRequest({ agreementId, ruling } = {}) {
  const r = typeof ruling === 'number' ? ruling : Number(String(ruling ?? '').trim());
  if (![0, 1, 2].includes(r)) {
    throw new ToolError('invalid_ruling', 'ruling must be 0, 1 or 2', { field: 'ruling' });
  }
  return {
    ...base('resolvePostCompletionDispute'),
    signature: 'resolvePostCompletionDispute(bytes32,uint8)',
    args: { agreementId: validAgreementId(agreementId), ruling: String(r) },
    note: 'Only the oracle callback may resolve; ruling 0=buyer, 1=seller, 2=split (contract convention).',
  };
}

export default {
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
};
