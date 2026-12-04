// Minimal OpenShop Paystack client (card rail, build plan §4.8). Mirrors the Anchor
// client's patterns but for Paystack's card-checkout + transfer + webhook surface.
// Paystack is the CARD rail (checkout + payouts); it never becomes the fiat-holding rail
// for milestone escrow — that stays Anchor (§4.8).
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.PAYSTACK_BASE_URL ?? 'https://api.paystack.co';

function envVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const text = readFileSync(join(__dirname, '..', '..', '.env'), 'utf8');
    const m = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    return m ? m[1].trim() : undefined;
  } catch {
    return undefined;
  }
}

function secretKey() {
  return envVar('PAYSTACK_SECRET_KEY');
}

async function request(path, { method = 'GET', body } = {}) {
  const key = secretKey();
  if (!key) throw new Error('PAYSTACK_SECRET_KEY not set');
  const headers = { accept: 'application/json', authorization: `Bearer ${key}` };
  if (body !== undefined) headers['content-type'] = 'application/json';

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }

  if (!res.ok) {
    const detail = json?.message || `HTTP ${res.status}`;
    throw new Error(`${path}: ${detail}`);
  }
  return json;
}

/// Paystack verifies webhooks with HMAC-SHA512 (hex) over the RAW body — note this is
/// SHA512, unlike Anchor's HMAC-SHA1. Timing-safe compare. Returns the parsed event.
function verifyWebhook(rawBody, signatureHeader) {
  const secret = secretKey();
  if (!secret) return { verified: false };
  if (!signatureHeader) return { verified: false };
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;

  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const a = Buffer.from(signature, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { verified: false };
  }
  let payload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return { verified: false };
  }
  return { verified: true, event: payload?.event, payload };
}

export const paystack = {
  // card checkout: returns `authorization_url` the buyer is redirected to.
  initializeTransaction: ({ email, amountKobo, reference, metadata }) =>
    request('/transaction/initialize', {
      method: 'POST',
      body: { email, amount: Number(amountKobo), reference, metadata },
    }),

  // confirm a card charge settled (re-query, never webhook-only).
  verifyTransaction: (reference) => request(`/transaction/verify/${encodeURIComponent(reference)}`),

  listBanks: () => request('/bank'),

  // payouts: create a recipient, then transfer.
  createTransferRecipient: ({ type, name, accountNumber, bankCode, currency }) =>
    request('/transferrecipient', {
      method: 'POST',
      body: { type, name, account_number: accountNumber, bank_code: bankCode, currency },
    }),

  initiateTransfer: ({ amountKobo, recipientCode, reason, reference }) =>
    request('/transfer', {
      method: 'POST',
      body: { source: 'balance', amount: Number(amountKobo), recipient: recipientCode, reason, reference },
    }),

  verifyTransfer: (transferCode) => request(`/transfer/verify/${encodeURIComponent(transferCode)}`),

  getBalance: () => request('/balance'),

  verifyWebhook,
};
