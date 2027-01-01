// Termii SMS delivery for phone OTPs.
//
// Mirrors the proven BuyChat V3 integration:
//   - always send the recipient as bare international digits (`234…`), never `+…`
//     (Termii accepts `+` but can silently drop delivery);
//   - generic only by default: send on the standard sender ID route —
//     the DND route is opt-in via TERMII_SMS_CHANNELS (e.g. "dnd,generic");
//     plain SMS uses dnd only when `from` is the special `N-Alert` sender;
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

/// Build the OTP deliver function used by the auth server.
export function createTermiiDelivery({
  apiKey = process.env.TERMII_API_KEY || '',
  senderId = process.env.TERMII_SENDER_ID || 'BuyChat',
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
    if (channel !== 'phone') {
      // Email delivery is not configured on this instance yet; keep the dev
      // fallback visible in logs rather than silently failing.
      process.stdout.write(`[openshop-auth] OTP for ${channel}:${destination}: ${code}\n`);
      return;
    }
    if (!apiKey) throw new Error('SMS is not configured yet');
    const message = otpMessage(code);
    const failures = [];
    for (const smsChannel of order) {
      try {
        const result = await sendTermiiSms({
          phone: destination,
          message,
          apiKey,
          senderId,
          baseUrl,
          channel: smsChannel,
          fetchImpl,
          timeoutMs,
        });
        return result;
      } catch (err) {
        failures.push(`${smsChannel}: ${err?.message ?? 'failed'}`);
      }
    }
    throw new Error(`could not send SMS (${failures.join('; ')})`);
  };
}
