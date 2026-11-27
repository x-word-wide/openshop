// Minimal OpenShop Anchor client (sandbox). Ports the proven BuyChat AnchorProvider
// patterns: `x-anchor-key` auth, JSON:API payloads, integer-kobo amounts.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE_URL = process.env.ANCHOR_BASE_URL ?? 'https://api.sandbox.getanchor.co';

function apiKey() {
  if (process.env.ANCHOR_API_KEY) return process.env.ANCHOR_API_KEY;
  try {
    const text = readFileSync(join(__dirname, '..', '..', '.env'), 'utf8');
    const m = text.match(/^ANCHOR_API_KEY=(.+)$/m);
    return m ? m[1].trim() : undefined;
  } catch {
    return undefined;
  }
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
};
