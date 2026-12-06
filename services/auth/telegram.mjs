// Telegram Login verification (build plan §4.1: "Telegram HMAC verification with bot
// token"). Verifies the Login Widget's signed auth data without trusting the client.
//
// Algorithm (https://core.telegram.org/widgets/login):
//   secret_key = SHA256(bot_token)
//   data_check_string = sorted "key=value" lines joined by '\n' (excluding `hash`)
//   hash = HMAC_SHA256(data_check_string, secret_key)  (hex, compared timing-safe)
import crypto from 'node:crypto';
import { safeEqual } from './oauth.mjs';

/// Verify a Telegram Login Widget payload. Returns the verified user fields (minus `hash`)
/// or throws. `authDate` is checked against an optional max age in seconds.
export function verifyTelegramLogin(authData, botToken, { maxAgeSeconds = 86400 } = {}) {
  if (!authData || typeof authData !== 'object') throw new Error('missing auth data');
  if (!botToken) throw new Error('TELEGRAM_BOT_TOKEN not set');
  const { hash, ...fields } = authData;
  if (!hash) throw new Error('missing hash');

  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');

  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const computed = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  if (!safeEqual(computed, hash)) throw new Error('telegram hash mismatch');

  if (fields.auth_date) {
    const age = Math.floor(Date.now() / 1000) - Number(fields.auth_date);
    if (age < 0 || age > maxAgeSeconds) throw new Error('telegram auth_date expired');
  }

  return { id: String(fields.id), firstName: fields.first_name, lastName: fields.last_name, username: fields.username };
}

export default { verifyTelegramLogin };
