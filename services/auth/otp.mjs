// Email/phone OTP (build plan §4.1). One-time codes for the email + phone sign-in methods.
//
// Codes are stored as salted SHA-256 hashes (never plaintext), compared timing-safe, and
// expire. Delivery (email/SMS) is the external provider's job — inject a `deliver`
// function; this module only mints/verifies codes.
import crypto from 'node:crypto';

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

/// 6-digit code (crypto-random, zero-padded).
export function generateOtp() {
  const n = crypto.randomInt(0, 1_000_000);
  return String(n).padStart(6, '0');
}

/// Salted hash for storage. `salt` is a per-user secret (e.g. session id / server secret).
export function hashOtp(code, salt) {
  return crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
}

/// Verify a code against its stored hash (timing-safe). `issuedAt` is the mint timestamp
/// (ms); codes older than `ttlMs` are rejected.
export function verifyOtp(code, expectedHash, salt, { issuedAt = Date.now(), ttlMs = OTP_TTL_MS } = {}) {
  if (Date.now() - issuedAt > ttlMs) return false;
  const actual = hashOtp(String(code), salt);
  return safeEqual(actual, expectedHash);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export default { generateOtp, hashOtp, verifyOtp };
