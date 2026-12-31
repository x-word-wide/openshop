// OpenShop agreement tools (embedded OpenCode host) (build plan §4.9, §4.28, §4.32).
//
// These are DETERMINISTIC tools — no language model lives here. A user's own AI
// (Claude, ChatGPT, a local model, or a custom agent) does the reasoning and drafting,
// then calls these tools to ground the result in OpenShop's exact fields and rules.
// The LLM is the brain; these tools are the hands and the guardrails.
//
// Money is integer kobo as decimal strings end-to-end (never floats, §4.32). The
// on-chain `PolicyAdapter` + the user's own wallet signature are the real enforcement
// gate; `validateDraft` here is a UX mirror, not a security boundary.
//
// The two-call confirm gate: `prepare` returns a single-use token and NO transaction
// submission. `confirm` requires the token plus an explicit `confirmed: true` from the
// human. This server never holds keys and never spends.

import { randomBytes } from 'node:crypto';
import { keccak256, toHex, isAddress, getAddress } from 'viem';
import { parseDeal } from './agent.mjs';
import { signUrlFor, appSignUrlFor } from './link.mjs';

export const BPS = 10_000n;
export const MAX_MILESTONES = 10;
export const MAX_FEE_BPS = 2_000; // 20% hard ceiling for a *draft*; protocol config is authoritative
export const WARN_FEE_BPS = 500; // >5% warns
export const DEFAULT_DISPUTE_WINDOW_DAYS = 7;
export const DEFAULT_FEE_BPS = 100;
export const MAX_TERMS_CHARS = 20_000;

export const DEAL_KINDS = ['sale', 'milestone', 'rental', 'swap', 'task', 'subscription'];

/// A tool-level error with a stable machine code (surfaced to the AI, never thrown raw).
export class ToolError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'ToolError';
    this.code = code;
    this.extra = extra;
  }
  toJSON() {
    return { code: this.code, message: this.message, ...this.extra };
  }
}

// ---------------------------------------------------------------- normalization

function stripAt(handle) {
  return String(handle ?? '').trim().replace(/^@+/, '').toLowerCase();
}

function asKoboString(value, field) {
  if (typeof value === 'string' && /^[0-9]+$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  throw new ToolError('invalid_amount', `${field} must be a non-negative integer kobo string`, { field });
}

function asInt(value, field, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isSafeInteger(n)) throw new ToolError('invalid_integer', `${field} must be an integer`, { field });
  return n;
}

function inferKind(text) {
  const t = String(text ?? '').toLowerCase();
  if (/\brent(al)?\b|\bbooking\b|\bapartment\b|\bgear\b|\bequipment\b/.test(t)) return 'rental';
  if (/\bswap\b|\bbarter\b|\btrade\b|\bexchange\b/.test(t)) return 'swap';
  if (/\btask\b|\berrand\b|\bdelivery\b|\bpickup\b|\bdrop[- ]?off\b/.test(t)) return 'task';
  if (/\bsubscription\b|\bretainer\b|\bmonthly\b|\bper month\b|\brecurring\b/.test(t)) return 'subscription';
  if (/\bsale\b|\bbuy\b|\bpurchase\b|\border\b/.test(t)) return 'sale';
  return 'milestone';
}

/// Parse free text into a draft. Role assignment is a *guess* — the user's AI must
/// confirm who is buyer and who is seller before preparing a money action.
export function parseDealDraft({ text, defaultFeeBps = DEFAULT_FEE_BPS } = {}) {
  if (typeof text !== 'string' || !text.trim()) {
    throw new ToolError('empty_text', 'text is required');
  }
  const parsed = parseDeal(text, { defaultFeeBps });
  return {
    version: 1,
    kind: inferKind(text),
    buyerHandle: parsed.buyerHandle,
    sellerHandle: parsed.sellerHandle,
    amountKobo: parsed.amountKobo == null ? null : String(parsed.amountKobo),
    milestones: parsed.milestones.map((m) => String(m)),
    feeBps: parsed.feeBps,
    disputeWindowDays: DEFAULT_DISPUTE_WINDOW_DAYS,
    terms: '',
    roleNote: 'Handles are extracted in reading order; confirm which party is the buyer and which is the seller.',
  };
}

/// Canonicalize any draft shape (from parse or from the model) into the tool schema.
export function normalizeDraft(raw = {}) {
  const kind = String(raw.kind ?? 'milestone').toLowerCase();
  const feeBps = asInt(raw.feeBps, 'feeBps', DEFAULT_FEE_BPS);
  const disputeWindowDays = asInt(raw.disputeWindowDays, 'disputeWindowDays', DEFAULT_DISPUTE_WINDOW_DAYS);

  let milestones;
  if (Array.isArray(raw.milestones) && raw.milestones.length > 0) {
    milestones = raw.milestones.map((m, i) => {
      const v = typeof m === 'object' && m !== null ? m.amountKobo ?? m.amount : m;
      return asKoboString(v, `milestones[${i}]`);
    });
  } else if (raw.amountKobo != null) {
    milestones = [asKoboString(raw.amountKobo, 'amountKobo')];
  } else {
    milestones = [];
  }

  const total = milestones.reduce((s, m) => s + BigInt(m), 0n);
  const amountKobo = raw.amountKobo != null ? asKoboString(raw.amountKobo, 'amountKobo') : String(total);

  const draft = {
    version: 1,
    kind,
    buyerHandle: stripAt(raw.buyerHandle) || null,
    sellerHandle: stripAt(raw.sellerHandle) || null,
    amountKobo,
    milestones,
    feeBps,
    disputeWindowDays,
    terms: typeof raw.terms === 'string' ? raw.terms : '',
  };
  if (raw.buyerAddress) draft.buyerAddress = raw.buyerAddress;
  if (raw.sellerAddress) draft.sellerAddress = raw.sellerAddress;
  return draft;
}

// ---------------------------------------------------------------- validation

/// Mirrors the on-chain `createAgreement` invariants (EscrowVault) closely enough
/// to catch mistakes before the user signs. Never claims to replace the contract.
export function validateDraft(input) {
  const errors = [];
  const warnings = [];
  let draft;
  try {
    draft = normalizeDraft(input);
  } catch (e) {
    if (e instanceof ToolError) return { ok: false, errors: [e.toJSON()], warnings, normalized: null, derived: null };
    throw e;
  }

  if (!DEAL_KINDS.includes(draft.kind)) {
    errors.push({ code: 'invalid_kind', message: `kind must be one of ${DEAL_KINDS.join(', ')}`, field: 'kind' });
  }
  for (const side of ['buyerHandle', 'sellerHandle']) {
    const h = draft[side];
    if (!h) errors.push({ code: 'missing_handle', message: `${side} is required`, field: side });
    else if (!/^[a-z0-9_]{1,32}$/.test(h)) {
      errors.push({ code: 'invalid_handle', message: `${side} must be 1-32 chars of a-z, 0-9, _`, field: side });
    }
  }
  if (draft.buyerHandle && draft.sellerHandle && draft.buyerHandle === draft.sellerHandle) {
    errors.push({ code: 'same_party', message: 'buyer and seller must be different', field: 'sellerHandle' });
  }

  if (!draft.amountKobo || BigInt(draft.amountKobo) <= 0n) {
    errors.push({ code: 'zero_amount', message: 'amountKobo must be greater than zero', field: 'amountKobo' });
  }
  if (draft.milestones.length < 1 || draft.milestones.length > MAX_MILESTONES) {
    errors.push({
      code: 'milestone_count',
      message: `milestones must contain 1-${MAX_MILESTONES} entries`,
      field: 'milestones',
    });
  }
  if (draft.milestones.some((m) => BigInt(m) <= 0n)) {
    errors.push({ code: 'zero_milestone', message: 'every milestone must be greater than zero', field: 'milestones' });
  }
  const sum = draft.milestones.reduce((s, m) => s + BigInt(m), 0n);
  if (BigInt(draft.amountKobo) !== sum) {
    errors.push({
      code: 'milestone_sum',
      message: `milestones sum to ${sum} kobo but amountKobo is ${draft.amountKobo}`,
      field: 'milestones',
    });
  }

  if (!Number.isInteger(draft.feeBps) || draft.feeBps < 0 || draft.feeBps >= Number(BPS)) {
    errors.push({ code: 'invalid_fee', message: 'feeBps must be an integer in [0, 10000)', field: 'feeBps' });
  } else if (draft.feeBps > MAX_FEE_BPS) {
    errors.push({ code: 'fee_too_high', message: `feeBps above the draft ceiling (${MAX_FEE_BPS})`, field: 'feeBps' });
  } else if (draft.feeBps > WARN_FEE_BPS) {
    warnings.push({ code: 'high_fee', message: `${draft.feeBps / 100}% is above the usual 5% protection fee`, field: 'feeBps' });
  }

  if (!Number.isInteger(draft.disputeWindowDays) || draft.disputeWindowDays < 1 || draft.disputeWindowDays > 365) {
    errors.push({
      code: 'invalid_window',
      message: 'disputeWindowDays must be an integer in [1, 365]',
      field: 'disputeWindowDays',
    });
  }
  if (draft.terms.length > MAX_TERMS_CHARS) {
    errors.push({ code: 'terms_too_long', message: `terms must be <= ${MAX_TERMS_CHARS} characters`, field: 'terms' });
  }

  for (const side of ['buyerAddress', 'sellerAddress']) {
    if (draft[side] === undefined) {
      warnings.push({ code: 'missing_address', message: `${side} is not set; required to build the transaction`, field: side });
    } else if (!isAddress(draft[side])) {
      errors.push({ code: 'invalid_address', message: `${side} is not a valid EVM address`, field: side });
    } else {
      draft[side] = getAddress(draft[side]);
    }
  }

  let derived = null;
  if (errors.length === 0) {
    const total = BigInt(draft.amountKobo);
    const fee = (total * BigInt(draft.feeBps)) / (BPS - BigInt(draft.feeBps));
    derived = {
      totalMilestoneKobo: total.toString(),
      feeKobo: fee.toString(),
      fundedAmountKobo: (total + fee).toString(),
      disputeWindowSeconds: String(draft.disputeWindowDays * 86_400),
    };
  }
  return { ok: errors.length === 0, errors, warnings, normalized: draft, derived };
}

// ---------------------------------------------------------------- clauses

const COMMON_CLAUSES = [
  {
    id: 'parties',
    title: 'Parties & identity',
    body:
      'The parties act through their OpenShop @handles. Each party is KYC-verified under the ' +
      'platform identity rules; the handles, not display names, identify the contracting parties.',
  },
  {
    id: 'scope',
    title: 'Scope of work',
    body:
      'The seller delivers the goods or services described in the deal sheet. Anything not ' +
      'described is out of scope and requires a new or amended deal sheet.',
  },
  {
    id: 'acceptance',
    title: 'Acceptance & proof',
    body:
      'Each milestone is released on the buyer\'s approval or, if the buyer does not act, on ' +
      'auto-release after the dispute window. Where a proof hash is set, the submitted proof ' +
      'must match it exactly.',
  },
  {
    id: 'dispute',
    title: 'Disputes',
    body:
      'Either party may raise a dispute before release. The dispute is resolved by the ' +
      'platform\'s oracle process; the outcome is final for the escrowed amount. Funds stay ' +
      'locked until resolution.',
  },
  {
    id: 'refund',
    title: 'Cancellation & refund',
    body:
      'Before fulfilment begins, cancellation returns the unreleased balance to the buyer, ' +
      'less any fee already earned. After fulfilment begins, cancellation follows the ' +
      'dispute process.',
  },
  {
    id: 'confidentiality',
    title: 'Confidentiality',
    body:
      'Each party keeps the other\'s non-public business information confidential and uses it ' +
      'only to perform this agreement.',
  },
  {
    id: 'ip',
    title: 'Intellectual property',
    body:
      'On full payment, the seller assigns to the buyer the rights in the deliverables created ' +
      'specifically for this deal. The seller retains pre-existing tools and background IP.',
  },
  {
    id: 'termination',
    title: 'Termination',
    body:
      'Either party may terminate for the other\'s material breach that remains uncured after ' +
      'notice. Termination does not release funds; the dispute process governs any balance.',
  },
];

const KIND_CLAUSES = {
  sale: {
    id: 'delivery',
    title: 'Delivery & title',
    body: 'Title and risk pass on delivery and acceptance. The item must match the listing description.',
  },
  milestone: {
    id: 'milestones',
    title: 'Milestones',
    body: 'Work is delivered in the listed milestones. Each milestone is approved and released independently.',
  },
  rental: {
    id: 'rental',
    title: 'Rental term & condition',
    body:
      'The renter returns the item by the agreed date and in the condition received, normal wear ' +
      'excepted. Late returns and damage are settled from the security deposit through the ' +
      'platform dispute process.',
  },
  swap: {
    id: 'swap',
    title: 'Two-way exchange',
    body:
      'Each party sends its item with proof; the swap completes when both sides confirm receipt. ' +
      'If one side does not send, the other may cancel and recover the locked balance.',
  },
  task: {
    id: 'task',
    title: 'Task performance',
    body:
      'The handler completes the task and submits the agreed proof (photo, QR, or drop-off code). ' +
      'Release follows proof acceptance or the auto-release window.',
  },
  subscription: {
    id: 'subscription',
    title: 'Recurring cycles',
    body:
      'The subscription runs for the listed cycles. Each cycle is released independently; a ' +
      'dispute isolates a single cycle and does not stop the others.',
  },
};

/// Deterministic clause templates to help with contracts and agreements. These are
/// starting points, not legal advice; counsel reviews the final terms (§8).
export function draftClauses({ kind = 'milestone', facts = {} } = {}) {
  const k = String(kind).toLowerCase();
  if (!DEAL_KINDS.includes(k)) {
    throw new ToolError('invalid_kind', `kind must be one of ${DEAL_KINDS.join(', ')}`, { field: 'kind' });
  }
  const clauses = [COMMON_CLAUSES[0], COMMON_CLAUSES[1], KIND_CLAUSES[k], ...COMMON_CLAUSES.slice(2)];
  return {
    kind: k,
    facts: facts && typeof facts === 'object' ? facts : {},
    clauses: clauses.map((c) => ({ ...c })),
    disclaimer:
      'Template clauses only — not legal advice. Nigerian counsel must review terms before mainnet use.',
  };
}

// ---------------------------------------------------------------- hashing & request

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = canonicalize(value[key]);
        return acc;
      }, {});
  }
  return value;
}

export function termsHashOf(draft) {
  return keccak256(toHex(JSON.stringify(canonicalize(draft))));
}

export function escrowAddress() {
  return process.env.ESCROW_ADDRESS || '0xFb128C555925B39D12C6119283103A4777bb3B00';
}

/// Build the exact `createAgreement` call the user's wallet will sign. Amounts stay
/// decimal strings; the client encodes them as uint256. No transaction is sent here.
export function buildCreateAgreementRequest(draft, addresses = {}) {
  const buyer = addresses.buyerAddress ?? draft.buyerAddress;
  const seller = addresses.sellerAddress ?? draft.sellerAddress;
  const missing = [];
  if (!buyer) missing.push('buyerAddress');
  if (!seller) missing.push('sellerAddress');
  if (missing.length) {
    throw new ToolError('missing_addresses', 'both party addresses are required to build the transaction', { missing });
  }
  if (!isAddress(buyer) || !isAddress(seller)) {
    throw new ToolError('invalid_address', 'buyerAddress and sellerAddress must be valid EVM addresses');
  }
  const termsHash = termsHashOf(draft);
  const milestones = draft.milestones.map((amount) => ({
    amount,
    dueDateHash: '0x' + '0'.repeat(64),
    proofHash: '0x' + '0'.repeat(64),
    released: false,
  }));
  return {
    contract: escrowAddress(),
    function: 'createAgreement',
    signature: 'createAgreement(address,address,(uint256,bytes32,bytes32,bool)[],uint256,uint256,bytes32)',
    args: {
      buyer: getAddress(buyer),
      seller: getAddress(seller),
      milestones,
      feeBps: draft.feeBps,
      disputeWindowSeconds: String(draft.disputeWindowDays * 86_400),
      termsHash,
    },
    termsHash,
  };
}

function summaryOf(draft, derived) {
  return {
    kind: draft.kind,
    buyer: `@${draft.buyerHandle}`,
    seller: `@${draft.sellerHandle}`,
    totalMilestoneKobo: derived.totalMilestoneKobo,
    feeKobo: derived.feeKobo,
    fundedAmountKobo: derived.fundedAmountKobo,
    milestones: draft.milestones.map((m) => String(m)),
    feeBps: draft.feeBps,
    disputeWindowDays: draft.disputeWindowDays,
  };
}

// ---------------------------------------------------------------- two-call confirm gate

/// Holds prepared agreements between `prepare` and `confirm`. Single-use tokens, TTL,
/// in-memory only. The server never holds keys and `confirm` never broadcasts — it hands
/// the signed-ready request back to the user's wallet.
export class AgreementSession {
  constructor({ ttlMs = 5 * 60 * 1000, now = () => Date.now(), onEvent = null } = {}) {
    this.ttlMs = ttlMs;
    this.now = now;
    this.pending = new Map();
    this.onEvent = onEvent;
  }

  /// Best-effort lifecycle notification (requested / confirmed / rejected / expired).
  /// A listener failure never affects the money gate.
  emit(kind, record) {
    if (typeof this.onEvent !== 'function') return;
    try {
      this.onEvent({
        kind,
        confirmToken: record.token,
        summary: record.summary,
        preparedBy: record.preparedBy,
        buyerAddress: record.request?.args?.buyer ?? null,
        sellerAddress: record.request?.args?.seller ?? null,
        expiresAt: new Date(record.expiresAt).toISOString(),
        signUrl: record.signUrl ?? null,
        appSignUrl: record.appSignUrl ?? null,
      });
    } catch {
      /* listener errors are not the caller's problem */
    }
  }

  prepare({ draft, addresses = {}, preparedBy = null } = {}) {
    const check = validateDraft(draft);
    if (!check.ok) {
      throw new ToolError('invalid_draft', 'draft failed validation', { errors: check.errors, warnings: check.warnings });
    }
    // Fold any separately-supplied addresses into the stored draft so the confirm step
    // can rebuild the same request even when the token holder does not repeat them.
    const stored = { ...check.normalized };
    for (const side of ['buyerAddress', 'sellerAddress']) {
      if (!addresses[side]) continue;
      if (!isAddress(addresses[side])) {
        throw new ToolError('invalid_address', `${side} must be a valid EVM address`, { field: side });
      }
      stored[side] = getAddress(addresses[side]);
    }
    const request = buildCreateAgreementRequest(stored, addresses);
    const token = randomBytes(24).toString('hex');
    const createdAt = this.now();
    const expiresAtMs = createdAt + this.ttlMs;
    const summary = summaryOf(check.normalized, check.derived);
    const expiresAt = new Date(expiresAtMs).toISOString();
    const signPayload = { request, summary, draft: stored, expiresAt };
    const record = {
      token,
      draft: stored,
      request,
      summary,
      warnings: check.warnings,
      preparedBy,
      createdAt,
      expiresAt: expiresAtMs,
      signUrl: signUrlFor(signPayload),
      appSignUrl: appSignUrlFor(signPayload),
    };
    this.pending.set(token, record);
    this.emit('requested', record);
    return {
      status: 'pending_confirmation',
      confirmToken: token,
      expiresAt,
      summary: record.summary,
      request,
      signUrl: record.signUrl,
      appSignUrl: record.appSignUrl,
      warnings: record.warnings,
      next:
        'Show this summary to the human and ask for explicit approval. Only then call ' +
        'openshop_confirm_agreement with { confirmToken, confirmed: true }. The server never signs or sends.',
    };
  }

  confirm(token, { confirmed } = {}) {
    const record = this.pending.get(token);
    if (!record) throw new ToolError('unknown_token', 'unknown or already-used confirmation token');
    if (this.now() > record.expiresAt) {
      this.pending.delete(token);
      this.emit('expired', record);
      throw new ToolError('expired_token', 'confirmation token expired; prepare the agreement again');
    }
    if (confirmed !== true) {
      throw new ToolError('confirmation_required', 'the human must explicitly confirm before this step');
    }
    // MONEY SAFETY: rebuild from the STORED draft only. Confirm cannot change any argument
    // (addresses included) after the human approved the preview — the token binds the terms.
    const request = buildCreateAgreementRequest(record.draft);
    this.pending.delete(token); // single use
    this.emit('confirmed', record);
    return {
      status: 'ready_to_submit',
      request,
      summary: record.summary,
      signUrl: signUrlFor({ request, summary: record.summary, draft: record.draft }),
      appSignUrl: appSignUrlFor({ request, summary: record.summary, draft: record.draft }),
      note:
        'Open signUrl in the web app and sign with the buyer or seller wallet. The page verifies ' +
        'the terms hash and shows the exact on-chain values. This server holds no keys and sends no transaction.',
    };
  }

  /// Approval card read: return the pending record for a confirmToken without
  /// consuming it. Expired tokens are dropped and reported as expired.
  peek(token) {
    const record = this.pending.get(token);
    if (!record) throw new ToolError('unknown_token', 'unknown or already-used confirmation token');
    if (this.now() > record.expiresAt) {
      this.pending.delete(token);
      this.emit('expired', record);
      throw new ToolError('expired_token', 'confirmation token expired; prepare the agreement again');
    }
    return {
      status: 'pending_confirmation',
      confirmToken: token,
      summary: record.summary,
      request: record.request,
      warnings: record.warnings,
      preparedBy: record.preparedBy,
      createdAt: new Date(record.createdAt).toISOString(),
      expiresAt: new Date(record.expiresAt).toISOString(),
      signUrl: record.signUrl,
      appSignUrl: record.appSignUrl,
    };
  }

  /// Reject a pending approval: discard the token so confirm can never release it.
  reject(token) {
    const record = this.pending.get(token);
    if (!record) throw new ToolError('unknown_token', 'unknown or already-used confirmation token');
    if (this.now() > record.expiresAt) {
      this.pending.delete(token);
      this.emit('expired', record);
      throw new ToolError('expired_token', 'confirmation token expired; prepare the agreement again');
    }
    this.pending.delete(token);
    this.emit('rejected', record);
    return {
      status: 'rejected',
      confirmToken: token,
      summary: record.summary,
      expiresAt: new Date(record.expiresAt).toISOString(),
      note: 'Rejected by the human — the prepared agreement is discarded. Re-prepare to try again.',
    };
  }

  clear() {
    this.pending.clear();
  }
}

export const defaultSession = new AgreementSession();
