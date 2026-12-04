// Minimal OpenShop Anchor client (sandbox). Ports the proven BuyChat AnchorProvider
// patterns: `x-anchor-key` auth, JSON:API payloads, integer-kobo amounts.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SocksProxyAgent } from 'socks-proxy-agent';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.ANCHOR_BASE_URL ?? 'https://api.sandbox.getanchor.co';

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

function apiKey() {
  return envVar('ANCHOR_API_KEY');
}

/// Optional SOCKS/HTTP proxy dispatcher (build plan §4.8 note): route Anchor requests
/// through a fixed-IP tunnel (e.g. `ANCHOR_PROXY=socks5h://127.0.0.1:1080` after
/// `ssh -D 1080 -N user@whitelisted-server`) so the API sees a whitelisted IP.
function proxyDispatcher() {
  const proxy = envVar('ANCHOR_PROXY');
  if (!proxy) return undefined;
  return new SocksProxyAgent(proxy);
}

function webhookSecret() {
  return envVar('ANCHOR_WEBHOOK_SECRET');
}

async function request(path, { method = 'GET', body, idempotencyKey } = {}) {
  const key = apiKey();
  if (!key) throw new Error('ANCHOR_API_KEY not set');
  const headers = { accept: 'application/json', 'x-anchor-key': key };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (idempotencyKey) headers['x-anchor-idempotent-key'] = idempotencyKey;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    ...(proxyDispatcher() ? { dispatcher: proxyDispatcher() } : {}),
  });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : undefined; } catch { json = undefined; }

  if (!res.ok) {
    const detail =
      json?.errors?.[0]?.detail || json?.errors?.[0]?.title || json?.message || `HTTP ${res.status}`;
    throw new Error(`${path}: ${detail}`);
  }
  return json;
}

export const anchor = {
  listBanks: () => request('/api/v1/banks'),

  // IndividualCustomer (no KYC tier — just wallet provisioning).
  createCustomer: (attrs) =>
    request('/api/v1/customers', {
      method: 'POST',
      body: { data: { type: 'IndividualCustomer', attributes: attrs } },
    }),

  createDepositAccount: (customerId, product = 'SAVINGS') =>
    request('/api/v1/accounts', {
      method: 'POST',
      body: {
        data: {
          type: 'DepositAccount',
          attributes: { productName: product },
          relationships: { customer: { data: { id: customerId, type: 'IndividualCustomer' } } },
        },
      },
    }),

  // TIER_2 KYC verification (billed per call in sandbox).
  verifyCustomer: (customerId, { bvn, dateOfBirth, gender }) =>
    request(`/api/v1/customers/${encodeURIComponent(customerId)}/verification/individual`, {
      method: 'POST',
      body: {
        data: {
          type: 'Verification',
          attributes: { level: 'TIER_2', level2: { bvn, dateOfBirth, gender } },
        },
      },
    }),

  getAccountNumber: (accountId) =>
    request(`/api/v1/account-numbers?AccountId=${encodeURIComponent(accountId)}`),

  getBalance: (accountId) =>
    request(`/api/v1/accounts/balance/${encodeURIComponent(accountId)}`),

  getCustomer: (customerId) =>
    request(`/api/v1/customers/${encodeURIComponent(customerId)}`),

  listAccounts: () => request('/api/v1/accounts'),

  listTransactions: (accountId, { pageSize = 20 } = {}) =>
    request(`/api/v1/transactions?accountId=${encodeURIComponent(accountId)}&page[size]=${pageSize}`),

  // ---- payouts (ported from BuyChat anchor.provider.ts) ----

  // Internal book transfer between two org accounts.
  bookTransfer: ({ source, destination, amountKobo, reason, reference }) =>
    request('/api/v1/transfers', {
      method: 'POST',
      idempotencyKey: reference,
      body: {
        data: {
          type: 'BookTransfer',
          attributes: { currency: 'NGN', amount: Number(amountKobo), reason, reference },
          relationships: {
            account: { data: { id: source.id, type: source.type } },
            destinationAccount: { data: { id: destination.id, type: destination.type } },
          },
        },
      },
    }),

  // External NIP transfer to a counterparty (seller/supplier bank account).
  outboundTransfer: ({ source, counterparty, amountKobo, reason, reference }) =>
    request('/api/v1/transfers', {
      method: 'POST',
      idempotencyKey: reference,
      body: {
        data: {
          type: 'NIPTransfer',
          attributes: { currency: 'NGN', amount: Number(amountKobo), reason, reference },
          relationships: {
            account: { data: { id: source.id, type: source.type } },
            counterParty: { data: { id: counterparty.id, type: 'CounterParty' } },
          },
        },
      },
    }),

  createCounterparty: ({ bankCode, accountNumber, accountName }) =>
    request('/api/v1/counterparties', {
      method: 'POST',
      body: {
        data: {
          type: 'CounterParty',
          attributes: { bankCode, accountNumber, accountName: accountName ?? '', verifyName: true },
        },
      },
    }),

  verifyTransfer: (transferId) =>
    request(`/api/v1/transfers/verify/${encodeURIComponent(transferId)}`),

  // ---- webhook verification (ported from BuyChat, HMAC-SHA1) ----
  //
  // Documented scheme: Base64(HMAC_SHA1_hexdigest(rawBody, secret)) — base64 wraps the
  // hex STRING, not the raw digest bytes. Timing-safe compare. Returns the parsed event.
  verifyWebhook: (rawBody, signatureHeader) => {
    const secret = webhookSecret();
    if (!secret) return { verified: false };
    if (!signatureHeader) return { verified: false };
    const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;

    const expected = Buffer.from(
      crypto.createHmac('sha1', secret).update(rawBody).digest('hex'),
    ).toString('base64');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { verified: false };
    }
    let payload;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return { verified: false };
    }
    const event = payload?.data ?? payload;
    return { verified: true, eventId: event?.id, eventType: event?.type, payload };
  },
};
