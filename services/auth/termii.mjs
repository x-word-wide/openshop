// Termii SMS delivery for phone OTPs.
//
// Mirrors the proven BuyChat V3 integration:
//   - always send the recipient as bare international digits (`234…`), never `+…`
//     (Termii accepts `+` but can silently drop delivery);
//   - managed OTP (/api/sms/otp/send) first, BuyChat-style: the provider
//     generates the 6-digit pin and returns a pinId to verify against;
//     plain SMS is the fallback (local code, stored hashed by the auth server);
//   - generic only by default — the DND route is opt-in via TERMII_SMS_CHANNELS
//     (e.g. "dnd,generic"); plain DND uses the special `N-Alert` sender;
//   - keep a per-request timeout so a hung Termii route never hangs sign-in;
//   - surface a concise error to the caller so the client can show a real failure
//     instead of claiming the code was sent.
//
// Env: TERMII_API_KEY, TERMII_SENDER_ID (default "BuyChat"),
//      TERMII_BASE_URL (default https://v3.api.termii.com),
//      TERMII_SMS_CHANNELS (default "generic" — no DND).

const DEFAULT_BASE_URL = 'https://v3.api.termii.com';
const DEFAULT_TIMEOUT_MS = 10_000;

/// Termii wants bare international digits (no plus, spaces or punctuation).
export function termiiRecipient(phone) {
  return String(phone ?? '').replace(/\D/g, '');
}

export function otpMessage(code) {
  // Last line is the WebOTP origin-bound format so Chrome on Android can autofill it.
  return `Your BuyChat verification code is: ${code}. Valid for 10 minutes.\n\n@buychat.ng #${code}`;
}

/// Send one plain SMS via a single Termii V3 channel. Throws with the provider
/// message on failure; returns the provider message id on success.
export async function sendTermiiSms({
  phone,
  message,
  apiKey,
  senderId = 'BuyChat',
  baseUrl = DEFAULT_BASE_URL,
  channel = 'generic',
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!apiKey) throw new Error('SMS is not configured yet');
  const to = termiiRecipient(phone);
  if (!to) throw new Error('enter a valid phone number');
  const url = `${String(baseUrl).replace(/\/+$/, '')}/api/sms/send`;
  const from = channel === 'dnd' ? 'N-Alert' : senderId;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      api_key: apiKey,
      to,
      from,
      sms: message,
      type: 'plain',
      channel,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok && (data.message_id || data.messageId || data.code === 'ok')) {
    return { messageId: data.message_id ?? data.messageId ?? null, channel };
  }
  const detail =
    (typeof data.message === 'string' && data.message) ||
    (typeof data.detail === 'string' && data.detail) ||
    `Termii rejected the message (HTTP ${res.status})`;
  throw new Error(detail);
}

/// Send a managed Termii OTP (BuyChat's primary method): the provider
/// generates the pin and returns a pinId. Throws with the provider message.
export async function sendTermiiManagedOtp({
  phone,
  apiKey,
  senderId = 'BuyChat',
  baseUrl = DEFAULT_BASE_URL,
  channel = 'generic',
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!apiKey) throw new Error('SMS is not configured yet');
  const to = termiiRecipient(phone);
  if (!to) throw new Error('enter a valid phone number');
  const res = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/api/sms/otp/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      api_key: apiKey,
      pin_type: 'NUMERIC',
      to,
      from: channel === 'dnd' ? 'N-Alert' : senderId,
      channel,
      pin_attempts: 3,
      pin_time_to_live: 10,
      pin_length: 6,
      pin_placeholder: '< 123456 >',
      message_text: 'Your BuyChat verification code is < 123456 >. Valid for 10 minutes.',
    }),
  });
  const data = await res.json().catch(() => ({}));
  const pinId = data.pinId ?? data.pin_id;
  if (res.ok && pinId) return { pinId, channel };
  throw new Error(
    (typeof data.message === 'string' && data.message) ||
      `Termii managed OTP rejected the message (HTTP ${res.status})`,
  );
}

/// Verify a code against a Termii-managed pinId. True only on explicit success.
export async function verifyTermiiManagedOtp({
  pinId,
  pin,
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUTothyMs,
} = {}) {
  if (!apiKey) return false;
  const res = await fetchImpl(`${String(baseUrl).replace(/\/+$/, '')}/api/sms/otp/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ api_key: apiKey, pin_id: pinId, pin }),
  });
  const data = await res.json().catch(() => ({}));
  return data.verified === true || data.verified === 'True';
}

export function emailOtpMessage(code) {
  return `Your BuyChat verification code is: ${code}. Valid for 10 minutes.\n\n@buychat.ng #${code}`;
}

/// Send one email via Termii's plain /api/email/send (BuyChat's email path).
/// Throws with the provider message on failure.
export async function sendTermiiEmail({
  email, message, apiKey, from = 'BuyChat <no-reply@buychat.ng>',
  baseUrl = DEFAULT_BASE_URL, fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const res = await fetchImpl(`${baseUrl}/api/email/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      api_key: apiKey,
      email_address: email,
      subject: 'Your BuyChat sign-in code',
      message,
      from,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error === true) {
    throw new Error(data?.message || `email send failed (${res.status})`);
  }
  return data;
}

/// Build the OTP deliver function used by the auth server.
export function createTermiiDelivery({
  apiKey = process.env.TERMII_API_KEY || '',
  senderId = process.env.TERMII_SENDER_ID || 'BuyChat',
  fromName = process.env.TERMII_EMAIL_FROM || 'BuyChat <no-reply@buychat.ng>',
  baseUrl = process.env.TERMII_BASE_URL || DEFAULT_BASE_URL,
  channels = (process.env.TERMII_SMS_CHANNELS || 'generic')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s === 'dnd' || s === 'generic'),
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const order = channels.length ? channels : ['generic'];
  return async function deliverOtp({ channel, destination, code }) {
    if (channel === 'email') {
      // BuyChat's email path: plain Termii /api/email/send carrying the local
      // code (auth server stored it hashed). No Google SMTP credentials needed.
      if (!apiKey) throw new Error('Email is not configured yet');
      await sendTermiiEmail({
        email: destination, message: emailOtpMessage(code),
        apiKey, from: fromName, baseUrl, fetchImpl, timeoutMs,
      });
      return { method: 'email' };
    }
    if (channel !== 'phone') {
      // Unknown channel: keep the dev fallback visible in logs rather than silently failing.
      process.stdout.write(`[openshop-auth] OTP for ${channel}:${destination}: ${code}\n`);
      return;
    }
    if (!apiKey) throw new Error('SMS is not configured yet');
    const message = otpMessage(code);
    const failures = [];
    for (const smsChannel of order) {
      // Managed OTP first (BuyChat's primary method): provider-generated pin,
      // verified server-side against the returned pinId. Plain SMS fallback
      // carries the local code the auth server stored hashed.
      for (const attempt of ['managed', 'plain']) {
        try {
          if (attempt === 'managed') {
            const { pinId } = await sendTermiiManagedOtp({
              phone: destination, apiKey, senderId, baseUrl, channel: smsChannel, fetchImpl, timeoutMs,
            });
            return { method: 'managed', pinId, channel: smsChannel };
          }
          await sendTermiiSms({
            phone: destination, message, apiKey, senderId, baseUrl,
            channel: smsChannel, fetchImpl, timeoutMs,
          });
          return { method: 'plain', channel: smsChannel };
        } catch (err) {
          failures.push(`${smsChannel} ${attempt}: ${err?.message ?? 'failed'}`);
        }
      }
    }
    throw new Error(`could not send SMS (${failures.join('; ')})`);
  };
}
