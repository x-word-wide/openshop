// Self-test for the webhook receiver: compute a valid HMAC-SHA1 signature (the exact
// Anchor scheme) and prove verifyAndDispatch verifies + dispatches it.
import crypto from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { verifyAndDispatch } from './receive.mjs';

// Set a webhook secret for the test (the client reads ANCHOR_WEBHOOK_SECRET from .env).
const secret = 'test-webhook-secret';
writeFileSync(new URL('../../.env', import.meta.url), `ANCHOR_WEBHOOK_SECRET=${secret}\n`, { flag: 'a' });

const body = JSON.stringify({
  data: {
    id: 'evt_123',
    type: 'customer.identification.approved',
    attributes: { customerId: 'anc_ind_cst' },
  },
});

// Anchor scheme: Base64(HMAC_SHA1_hexdigest(rawBody, secret)).
const signature = Buffer.from(
  crypto.createHmac('sha1', secret).update(body).digest('hex'),
).toString('base64');

let kycEvent = null;
const r = verifyAndDispatch(body, { 'x-anchor-signature': signature }, {
  onKycStatus: (e) => { kycEvent = e; },
});

console.log('verified:', r.verified, '— eventType:', r.eventType);
console.log('kyc handler fired with status:', kycEvent?.status);

// negative: tampered body
const bad = verifyAndDispatch('{"tampered":true}', { 'x-anchor-signature': signature }, {});
console.log('tampered body rejected:', bad.verified === false ? 'YES ✓' : 'NO ✗');
