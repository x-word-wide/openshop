// Decode + verify an agent-issued sign link on mobile.
//
// The OpenCode host (`services/chat/link.mjs`) returns `<web>/deal/new#<base64url>` after
// the human confirms a prepared agreement. That link is public deal data, so the app does
// not trust it: it re-derives the terms hash from the canonical draft with the same rule as
// `services/chat/tools.mjs` and refuses to build a transaction if anything disagrees.
//
// This module is deliberately dependency-light (viem only, no React Native APIs) so it can
// be exercised with Node's type stripping in `scripts/check-agreement-link.mjs`.

import { getAddress, isAddress, keccak256, toHex, type Address, type Hex } from "viem";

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

export interface VerifyResult {
  ok: boolean;
  reason?: string;
}

const B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// base64url (no padding required) → bytes. Pure JS so Hermes, Node and the web all agree.
export function base64UrlToBytes(encoded: string): Uint8Array {
  const cleaned = encoded.replace(/[-_]/g, (c) => (c === "-" ? "+" : "/")).replace(/=+$/, "").replace(/\s+/g, "");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const value = B64_ALPHABET.indexOf(cleaned[i]);
    if (value < 0) throw new Error("The sign link is not valid base64url.");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

/// Minimal UTF-8 decoder (covers Naira signs, accents and emoji in deal terms).
export function utf8Decode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
      continue;
    }
    if ((b0 & 0xe0) === 0xc0) {
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) !== 0x80) throw new Error("The sign link has invalid UTF-8.");
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      i += 2;
      continue;
    }
    if ((b0 & 0xf0) === 0xe0) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) throw new Error("The sign link has invalid UTF-8.");
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      i += 3;
      continue;
    }
    if ((b0 & 0xf8) === 0xf0) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        throw new Error("The sign link has invalid UTF-8.");
      }
      const codePoint = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      if (codePoint > 0x10ffff) throw new Error("The sign link has invalid UTF-8.");
      out += String.fromCodePoint(codePoint);
      i += 4;
      continue;
    }
    throw new Error("The sign link has invalid UTF-8.");
  }
  return out;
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

/// Pull the base64url payload out of a full URL, a custom-scheme link, or a raw payload.
export function payloadFromLink(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;

  const hashIndex = input.indexOf("#");
  if (hashIndex >= 0) {
    const fragment = input.slice(hashIndex + 1).replace(/^sign=/, "");
    if (fragment) return fragment;
  }

  const query = input.match(/[?&](?:sign|payload)=([^&]+)/);
  if (query) return decodeURIComponent(query[1]);

  // A raw payload (what the "copy payload" fallback gives) contains only base64url chars.
  if (/^[A-Za-z0-9_-]{16,}$/.test(input)) return input;
  return null;
}

/// Build the in-app route for any sign link (custom scheme, web hash, query, or raw payload).
export function agentRouteFromLink(raw: string): string | null {
  const encoded = payloadFromLink(raw);
  if (!encoded) return null;
  return `/account/agent?payload=${encodeURIComponent(encoded)}`;
}

export function decodeSignPayload(encoded: string): SignPayload {
  const text = utf8Decode(base64UrlToBytes(encoded));
  let parsed: SignPayload;
  try {
    parsed = JSON.parse(text) as SignPayload;
  } catch {
    throw new Error("The sign link does not contain readable JSON.");
  }
  if (!parsed || parsed.v !== 1 || !parsed.request || !parsed.draft) {
    throw new Error("Unsupported or incomplete sign payload.");
  }
  return parsed;
}

const sameAddress = (a: string, b: string) => isAddress(a) && isAddress(b) && getAddress(a) === getAddress(b);

/// Verify the payload against the escrow contract this build is configured for.
export function verifyPayload(payload: SignPayload, { escrow }: { escrow: string }): VerifyResult {
  const { draft, request } = payload;
  const args = request?.args;
  if (!args) return { ok: false, reason: "The sign link has no transaction arguments." };
  if (request.function !== "createAgreement") {
    return { ok: false, reason: `Unexpected function: ${request.function}` };
  }
  if (!sameAddress(request.contract, escrow)) {
    return { ok: false, reason: "This link targets a different escrow contract than this app is configured for." };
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
  if (!buyer || !seller) return { ok: false, reason: "The draft has no buyer/seller addresses." };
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
    const milestone = txMilestones[i];
    if (String(milestone.amount) !== String(draftMilestones[i])) {
      return { ok: false, reason: `Milestone ${i + 1} amount does not match the draft.` };
    }
    if (milestone.released !== false) {
      return { ok: false, reason: "A milestone is already marked released." };
    }
  }

  const sum = draftMilestones.reduce((acc, amount) => acc + BigInt(amount), 0n);
  if (sum !== BigInt(draft.amountKobo)) {
    return { ok: false, reason: "Milestones do not sum to the agreed total." };
  }

  return { ok: true };
}

/// Which side of this agreement the connected wallet is on, if any.
export function partyRole(payload: SignPayload, account: string): "buyer" | "seller" | null {
  if (!account || !isAddress(account)) return null;
  const { buyer, seller } = payload.request.args;
  if (sameAddress(account, buyer)) return "buyer";
  if (sameAddress(account, seller)) return "seller";
  return null;
}

/// Convert a verified request into the exact `createAgreement` argument tuple.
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

export default {
  payloadFromLink,
  agentRouteFromLink,
  decodeSignPayload,
  verifyPayload,
  termsHashOfDraft,
  partyRole,
  toCreateAgreementArgs,
};
