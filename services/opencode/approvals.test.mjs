// Test-only: approval lifecycle → notification ingest bridge.
import assert from 'node:assert';
import { emitApproval, approvalNotificationEvent } from './approvals.mjs';
import { AgreementSession } from '../chat/tools.mjs';

const BUYER = '0x1111111111111111111111111111111111111111';
const SELLER = '0x2222222222222222222222222222222222222222';

const sent = [];
const fetchImpl = async (url, init) => {
  sent.push({ url, body: JSON.parse(init.body) });
  return new Response('{}', { status: 200 });
};

// A prepared agreement emits `requested` with addresses + expiry.
let now = Date.parse('2026-01-01T00:00:00Z');
const events = [];
const session = new AgreementSession({ now: () => now, onEvent: (e) => events.push(e) });
const draft = {
  kind: 'sale',
  buyerHandle: 'kemi',
  sellerHandle: 'tunde',
  amountKobo: '5000000',
  milestones: ['5000000'],
  terms: 'Logo design',
};
const prepared = session.prepare({
  draft,
  addresses: { buyerAddress: BUYER, sellerAddress: SELLER },
});
assert.strictEqual(events.length, 1);
assert.strictEqual(events[0].kind, 'requested');
assert.strictEqual(events[0].buyerAddress, BUYER);
assert.strictEqual(events[0].expiresAt, prepared.expiresAt);

// The sign link carries the expiry for the UI countdown.
const encoded = prepared.signUrl.split('#')[1];
const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
assert.strictEqual(payload.expiresAt, prepared.expiresAt);

// Notification event maps to the approval surface and the owner address.
const notifyEvent = approvalNotificationEvent(events[0], { ownerAddress: BUYER });
assert.deepStrictEqual(
  { surface: notifyEvent.surface, event: notifyEvent.event, account: notifyEvent.args.account },
  { surface: 'approval', event: 'Requested', account: BUYER }
);

// Emit posts to the ingest endpoint only when NOTIFY_URL is configured.
assert.strictEqual(await emitApproval(events[0], {}), false);
assert.strictEqual(await emitApproval(events[0], { notifyUrl: 'http://notify.test/', ownerAddress: BUYER, fetchImpl }), true);
assert.strictEqual(sent.length, 1);
assert.strictEqual(sent[0].url, 'http://notify.test/api/v1/ingest');
assert.strictEqual(sent[0].body.event, 'Requested');

// Unknown kinds are ignored.
assert.strictEqual(approvalNotificationEvent({ kind: 'bogus', confirmToken: 'x' }), null);

// Confirm → confirmed, then an expired token → expired on peek.
session.confirm(prepared.confirmToken, { confirmed: true });
assert.strictEqual(events.at(-1).kind, 'confirmed');
const p2 = session.prepare({
  draft,
  addresses: { buyerAddress: BUYER, sellerAddress: SELLER },
});
now += 6 * 60 * 1000;
assert.throws(() => session.peek(p2.confirmToken), (e) => e.code === 'expired_token');
assert.strictEqual(events.at(-1).kind, 'expired');

console.log('OK: approval requested/confirmed/expired events, expiry in sign link, ingest bridge');
