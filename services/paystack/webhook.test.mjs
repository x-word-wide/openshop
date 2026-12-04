// Test-only: Paystack webhook verification (HMAC-SHA512, tamper rejection). No network
// access or live credentials needed — the secret is set inline for the test.
import assert from 'node:assert';
import { paystack } from './paystack-client.mjs';

process.env.PAYSTACK_SECRET_KEY = 'sk_test_secret';

const body = JSON.stringify({ event: 'charge.success', data: { reference: 'ref-1' } });

// compute the valid signature exactly as Paystack does: HMAC-SHA512 (hex)
import crypto from 'node:crypto';
const validSig = crypto.createHmac('sha512', 'sk_test_secret').update(body).digest('hex');

// 1. valid signature -> verified
assert.deepStrictEqual(paystack.verifyWebhook(body, validSig).verified, true);

// 2. tampered body -> rejected
const tampered = body.replace('charge.success', 'charge.failed');
assert.deepStrictEqual(paystack.verifyWebhook(tampered, validSig).verified, false);

// 3. wrong signature -> rejected
assert.deepStrictEqual(paystack.verifyWebhook(body, 'deadbeef').verified, false);

// 4. missing signature -> rejected
assert.deepStrictEqual(paystack.verifyWebhook(body, undefined).verified, false);

console.log('paystack webhook verification: OK (valid accepted, tampered/wrong/missing rejected)');
