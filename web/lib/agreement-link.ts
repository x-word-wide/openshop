// Decode + verify the payload in an agent-issued sign link (`/deal/new#<base64url>`).
//
// The link is public deal data, so the page does not trust it blindly. It re-derives the
// terms hash from the canonical draft with the same rule as `services/chat/tools.mjs` and
// refuses to build a transaction if the request and draft disagree.

import {
  getAddress,
  isAddress,
  keccak256,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { CONTRACTS } from "./contracts";

export interface AgreementDraft {
  version: number;
  kind: string;
  buyerHandle: string;
  sellerHandle: string;
  amountKobo: string;
  milestones: string[];
  feeBps: number;
  disputeWindowDays: number;
  terms: string;
  buyerAddress?: string;
  sellerAddress?: string;
}

export interface AgreementMilestone {
  amount: string;
  dueDateHash: string;
  proofHash: string;
  released: boolean;
}

export interface AgreementRequest {
  contract: string;
  function: string;
  signature: string;
  args: {
    buyer: string;
    seller: string;
    milestones: AgreementMilestone[];
    feeBps: number | string;
    disputeWindowSeconds: string;
    termsHash: string;
  };
  termsHash: string;
}

export interface AgreementSummary {
  kind: string;
  buyer: string;
  seller: string;
  totalMilestoneKobo: string;
  feeKobo: string;
  fundedAmountKobo: string;
  milestones: string[];
  feeBps: number;
  disputeWindowDays: number;
}

export interface SignPayload {
  v: 1;
  draft: AgreementDraft;
  summary: AgreementSummary | null;
  request: AgreementRequest;
  /// ISO timestamp of the pending-approval window (set for prepare links).
  expiresAt?: string;
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = canonicalize((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}

export function termsHashOfDraft(draft: AgreementDraft): Hex {
  return keccak256(toHex(JSON.stringify(canonicalize(draft))));
}

export function decodeSignPayload(encoded: string): SignPayload {
  const b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const text = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(text) as SignPayload;
  if (!parsed || parsed.v !== 1 || !parsed.request || !parsed.draft) {
    throw new Error("unsupported or incomplete sign payload");
  }
  return parsed;
}

const sameAddress = (a: string, b: string) =>
  isAddress(a) && isAddress(b) && getAddress(a) === getAddress(b);

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

export function verifyPayload(payload: SignPayload): VerifyResult {
  const { draft, request } = payload;
  const args = request?.args;
  if (!args) return { ok: false, reason: "The sign link has no transaction arguments." };
  if (request.function !== "createAgreement") {
    return { ok: false, reason: `Unexpected function: ${request.function}` };
  }
  if (!sameAddress(request.contract, CONTRACTS.escrow)) {
    return {
      ok: false,
      reason: "This link targets a different escrow contract than this app is configured for.",
    };
  }

  const expectedHash = termsHashOfDraft(draft);
  if (String(args.termsHash).toLowerCase() !== expectedHash.toLowerCase()) {
    return { ok: false, reason: "The terms hash doesn’t match the draft. This link was altered." };
  }
  if (String(request.termsHash).toLowerCase() !== expectedHash.toLowerCase()) {
    return { ok: false, reason: "The request hash doesn’t match the draft. This link was altered." };
  }

  const buyer = draft.buyerAddress;
  const seller = draft.sellerAddress;
  if (!buyer || !seller) {
    return { ok: false, reason: "The draft has no buyer/seller addresses." };
  }
  if (!sameAddress(args.buyer, buyer) || !sameAddress(args.seller, seller)) {
    return { ok: false, reason: "Buyer/seller addresses do not match the draft." };
  }
  if (sameAddress(args.buyer, args.seller)) {
    return { ok: false, reason: "Buyer and seller must be different." };
  }

  if (Number(args.feeBps) !== draft.feeBps) {
    return { ok: false, reason: "Fee does not match the draft." };
  }
  if (String(args.disputeWindowSeconds) !== String(draft.disputeWindowDays * 86_400)) {
    return { ok: false, reason: "Dispute window does not match the draft." };
  }

  const draftMilestones = draft.milestones;
  const txMilestones = args.milestones ?? [];
  if (draftMilestones.length !== txMilestones.length) {
    return { ok: false, reason: "Milestone count does not match the draft." };
  }
  for (let i = 0; i < draftMilestones.length; i += 1) {
    const m = txMilestones[i];
    if (String(m.amount) !== String(draftMilestones[i])) {
      return { ok: false, reason: `Milestone ${i + 1} amount does not match the draft.` };
    }
    if (m.released !== false) {
      return { ok: false, reason: "A milestone is already marked released." };
    }
  }

  const sum = draftMilestones.reduce((acc, m) => acc + BigInt(m), 0n);
  if (sum !== BigInt(draft.amountKobo)) {
    return { ok: false, reason: "Milestones do not sum to the agreed total." };
  }

  return { ok: true };
}

/// Convert the verified request into the exact `createAgreement` argument tuple.
export function toCreateAgreementArgs(request: AgreementRequest) {
  const a = request.args;
  return [
    getAddress(a.buyer) as Address,
    getAddress(a.seller) as Address,
    a.milestones.map((m) => ({
      amount: BigInt(m.amount),
      dueDateHash: m.dueDateHash as Hex,
      proofHash: m.proofHash as Hex,
      released: Boolean(m.released),
    })),
    BigInt(a.feeBps),
    BigInt(a.disputeWindowSeconds),
    a.termsHash as Hex,
  ] as const;
}
