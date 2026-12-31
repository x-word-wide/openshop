// Offline parity check for the mobile sign-link verifier.
//
// Runs the real agreement tools (`services/chat/tools.mjs`) to produce a `signUrl`, then feeds
// it through the exact decode + verify code the app uses. No network, no wallet, no chain.
//
//   node --experimental-strip-types scripts/check-agreement-link.mjs
//
// Catches drift between the server's canonical draft/hash rules and the mobile app — the
// link is only useful if both sides agree byte-for-byte.

import assert from "node:assert/strict";
import { AgreementSession } from "../../services/chat/tools.mjs";
import {
  base64UrlToBytes,
  decodeSignPayload,
  partyRole,
  payloadFromLink,
  termsHashOfDraft,
  toCreateAgreementArgs,
  utf8Decode,
  verifyPayload,
} from "../src/agreement-link.ts";

// The host default escrow (services/chat/chain.mjs) — honors ESCROW_ADDRESS like the server does.
const ESCROW = process.env.ESCROW_ADDRESS || "0xFb128C555925B39D12C6119283103A4777bb3B00";
const BUYER = "0x1111111111111111111111111111111111111111";
const SELLER = "0x2222222222222222222222222222222222222222";

// 1. base64url + UTF-8 round-trip (Naira sign, accents, emoji in terms).
{
  const text = "Logo — ₦5,000.00 · café · 🚀";
  const encoded = Buffer.from(text, "utf8").toString("base64url");
  assert.equal(utf8Decode(base64UrlToBytes(encoded)), text, "base64url/UTF-8 round-trip");
}

// 2. A real single-milestone payload from the server.
const session = new AgreementSession();
const prepared = session.prepare({
  draft: {
    kind: "milestone",
    buyerHandle: "kemi",
    sellerHandle: "tunde",
    amountKobo: "5000000",
    milestones: ["2500000", "2500000"],
    feeBps: 100,
    disputeWindowDays: 7,
    terms: "Two logo rounds — ₦50,000 total",
    buyerAddress: BUYER,
    sellerAddress: SELLER,
  },
});

const encoded = payloadFromLink(prepared.signUrl);
assert.ok(encoded, "payload extracted from signUrl");
assert.equal(payloadFromLink(prepared.appSignUrl), encoded, "appSignUrl carries the same payload");
const payload = decodeSignPayload(encoded);

assert.equal(payload.v, 1, "payload version");
assert.equal(payload.request.function, "createAgreement", "function");
assert.equal(payload.request.contract, ESCROW, "escrow target");
assert.ok(payload.draft.terms.includes("₦"), "UTF-8 terms preserved");
assert.equal(verifyPayload(payload, { escrow: ESCROW }).ok, true, "genuine link verifies");

// 3. Hash parity with the canonical rule.
assert.equal(
  payload.request.termsHash.toLowerCase(),
  termsHashOfDraft(payload.draft).toLowerCase(),
  "terms hash parity",
);

// 4. Party resolution matches the connected wallet.
assert.equal(partyRole(payload, BUYER), "buyer", "buyer role");
assert.equal(partyRole(payload, SELLER), "seller", "seller role");
assert.equal(partyRole(payload, "0x3333333333333333333333333333333333333333"), null, "stranger role");

// 5. Transaction args mirror the prepared request exactly.
const args = toCreateAgreementArgs(payload.request);
assert.equal(args[0].toLowerCase(), BUYER.toLowerCase());
assert.equal(args[1].toLowerCase(), SELLER.toLowerCase());
assert.equal(args[2].length, 2, "two milestones");
assert.equal(args[2][0].amount, 2500000n);
assert.equal(args[2][1].amount, 2500000n);
assert.equal(args[3], 100n, "fee bps");
assert.equal(args[4], 7n * 86400n, "dispute window seconds");
assert.equal(args[5].toLowerCase(), payload.request.termsHash.toLowerCase());

// 6. Tampering is refused.
{
  const tampered = structuredClone(payload);
  tampered.draft.terms = "Something else";
  assert.equal(verifyPayload(tampered, { escrow: ESCROW }).ok, false, "tampered terms rejected");
}
{
  const tampered = structuredClone(payload);
  tampered.request.args.milestones[0].amount = "1";
  assert.equal(verifyPayload(tampered, { escrow: ESCROW }).ok, false, "tampered milestone rejected");
}
{
  const tampered = structuredClone(payload);
  tampered.draft.milestones = ["2500000", "2400000"];
  assert.equal(verifyPayload(tampered, { escrow: ESCROW }).ok, false, "milestone sum rejected");
}
{
  const tampered = structuredClone(payload);
  tampered.request.args.feeBps = 900;
  assert.equal(verifyPayload(tampered, { escrow: ESCROW }).ok, false, "fee mismatch rejected");
}

// 7. A link for another escrow is refused.
assert.equal(
  verifyPayload(payload, { escrow: "0x5FbDB2315678afecb367f032d93F642f64180aa3" }).ok,
  false,
  "wrong escrow rejected",
);

// 8. Link formats: https hash, custom scheme, query, raw payload.
for (const link of [
  `https://openshop.ng/deal/new#${encoded}`,
  `openshop://sign#${encoded}`,
  `openshop://sign?sign=${encoded}`,
  encoded,
]) {
  assert.equal(payloadFromLink(link), encoded, `extracts payload from ${link.slice(0, 32)}…`);
}

// 9. Garbage fails closed.
assert.equal(payloadFromLink("not a link"), null);
assert.throws(() => decodeSignPayload("%%%%"), /base64url/);
assert.throws(() => decodeSignPayload(Buffer.from('{"v":2}', "utf8").toString("base64url")), /Unsupported/);

// 10. The single-call confirm gate is still the server's, not the app's.
assert.throws(() => session.confirm(prepared.confirmToken, { confirmed: false }), /explicitly confirm/);
const confirmed = session.confirm(prepared.confirmToken, { confirmed: true });
assert.equal(confirmed.status, "ready_to_submit");
assert.equal(verifyPayload(decodeSignPayload(payloadFromLink(confirmed.signUrl)), { escrow: ESCROW }).ok, true);

console.log("mobile sign-link: OK (decode, hash parity, party roles, args, tamper + escrow rejection)");

// 11. Deep-link route helper keeps the payload through URL encoding.
import { agentRouteFromLink } from "../src/agreement-link.ts";
for (const link of [`https://buychat.ng/deal/new#${encoded}`, `openshop://sign#${encoded}`]) {
  const route = agentRouteFromLink(link);
  assert.ok(route && route.startsWith("/account/agent?payload="), "routes to approval card");
  assert.equal(decodeURIComponent(route.split("payload=")[1]), encoded);
}
assert.equal(agentRouteFromLink("not a sign link"), null);
