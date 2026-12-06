// Test-only: social-auth primitives — PKCE/state, Telegram HMAC, OTP hash/verify.
import assert from 'node:assert';
import crypto from 'node:crypto';
import { safeEqual, generateState, generatePkce, verifyGoogleIdToken } from './oauth.mjs';
import { verifyTelegramLogin } from './telegram.mjs';
import { generateOtp, hashOtp, verifyOtp } from './otp.mjs';

// 1. PKCE (S256): challenge == base64url(sha256(verifier)).
const { codeVerifier, codeChallenge } = generatePkce();
assert.strictEqual(
  codeChallenge,
  crypto.createHash('sha256').update(codeVerifier).digest('base64url'),
);
assert.notStrictEqual(codeVerifier, codeChallenge);

// 2. State is random (two mints differ) and non-empty.
assert.ok(generateState().length >= 32);
assert.notStrictEqual(generateState(), generateState());

// 3. Timing-safe compare.
assert.strictEqual(safeEqual('abc123', 'abc123'), true);
assert.strictEqual(safeEqual('abc123', 'abc124'), false);
assert.strictEqual(safeEqual('abc123', 'short'), false);

// 4. Telegram login: build a signed payload with the documented algorithm, verify it, then
//    tamper a field and confirm rejection.
const botToken = '123456:ABC-DEF1234ghijkl';
const secretKey = crypto.createHash('sha256').update(botToken).digest();
const fields = { id: '900000001', first_name: 'Ada', auth_date: String(Math.floor(Date.now() / 1000)) };
const dataCheckString = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
const user = verifyTelegramLogin({ ...fields, hash }, botToken);
assert.strictEqual(user.id, '900000001');
assert.strictEqual(user.firstName, 'Ada');

assert.throws(() => verifyTelegramLogin({ ...fields, first_name: 'Eve', hash }, botToken), /mismatch/);
const expiredFields = { id: '900000001', first_name: 'Ada', auth_date: String(Math.floor(Date.now() / 1000) - 100) };
const expiredHash = crypto.createHmac('sha256', secretKey).update(Object.keys(expiredFields).sort().map((k) => `${k}=${expiredFields[k]}`).join('\n')).digest('hex');
assert.throws(() => verifyTelegramLogin({ ...expiredFields, hash: expiredHash }, botToken, { maxAgeSeconds: 60 }), /auth_date/);

// 5. OTP: 6 digits, salted-hash verify, wrong code + expiry rejected.
const salt = 'session-secret';
const code = generateOtp();
assert.match(code, /^\d{6}$/);
const stored = hashOtp(code, salt);
assert.strictEqual(verifyOtp(code, stored, salt), true);
assert.strictEqual(verifyOtp('000000', stored, salt), false);
assert.strictEqual(verifyOtp(code, stored, salt, { issuedAt: Date.now() - 11 * 60 * 1000 }), false);

console.log('auth: OK (PKCE S256 + state + timing-safe compare + Telegram HMAC + OTP hash/verify/expiry)');
