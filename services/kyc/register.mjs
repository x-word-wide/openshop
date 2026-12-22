// KYC registration endpoint — links Anchor customerId → smart account address.
//
// When a user initiates KYC (during wallet provisioning), the client calls this endpoint
// to register the mapping. When Anchor's webhook fires later with the customerId, the
// bridge can look up the smart account and link it to the KYC nullifier.
//
// Env:
//   KYC_PORT (default 3014), KYC_HOST (default 127.0.0.1)
//
// Run: node services/kyc/register.mjs

import { createServer } from 'node:http';
import { createKycMappingStore } from './kyc-mapping.mjs';

const PORT = Number(process.env.KYC_PORT || 3014);
const HOST = process.env.KYC_HOST || '127.0.0.1';
const MAX_BODY = 64 * 1024;

const store = createKycMappingStore();

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function send(res, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('invalid JSON body');
  }
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
function isAddress(v) {
  return typeof v === 'string' && ADDRESS_RE.test(v);
}

export function createRegisterServer({ mappingStore = store } = {}) {
  return createServer(async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const path = url.pathname;

    try {
      // -- health
      if (path === '/healthz') {
        return send(res, 200, { ok: true, server: 'openshop-kyc-register' });
      }

      // -- register mapping (customerId → account)
      if (req.method === 'POST' && path === '/kyc/register') {
        const body = await readJson(req);
        const { customerId, account } = body;

        if (!customerId || typeof customerId !== 'string') {
          return send(res, 400, { error: 'customerId required' });
        }
        if (!isAddress(account)) {
          return send(res, 400, { error: 'account (address) required' });
        }

        const result = mappingStore.register(customerId, account);
        return send(res, 200, { ok: true, ...result });
      }

      // -- lookup mapping (for debugging/monitoring)
      if (req.method === 'GET' && path === '/kyc/lookup') {
        const customerId = url.searchParams.get('customerId');
        if (!customerId) {
          return send(res, 400, { error: 'customerId required' });
        }

        const account = mappingStore.lookup(customerId);
        if (!account) {
          return send(res, 404, { error: 'not found or expired' });
        }

        return send(res, 200, { customerId, account });
      }

      // -- remove mapping (after successful KYC write)
      if (req.method === 'DELETE' && path === '/kyc/register') {
        const customerId = url.searchParams.get('customerId');
        if (!customerId) {
          return send(res, 400, { error: 'customerId required' });
        }

        const removed = mappingStore.remove(customerId);
        return send(res, 200, { ok: true, removed });
      }

      // -- list all mappings (for debugging)
      if (req.method === 'GET' && path === '/kyc/list') {
        const mappings = mappingStore.list();
        return send(res, 200, { mappings });
      }

      send(res, 404, { error: 'not found' });
    } catch (err) {
      console.error('KYC register server error:', err);
      send(res, 500, { error: err.message || 'internal error' });
    }
  });
}

export function start() {
  const server = createRegisterServer();
  server.listen(PORT, HOST, () => {
    console.log(`openshop-kyc-register on http://${HOST}:${PORT}`);
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start();
}

export default { createRegisterServer, start };
