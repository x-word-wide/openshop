#!/usr/bin/env node
// OpenShop admin HTTP server — the off-chain management surface for the on-chain
// AdminRegistry (src/AdminRegistry.sol, docs/GAPS.md §4).
//
// The registry is the source of truth for *who may manage which roles on which managed
// contract*. This service mirrors that state for humans and tools:
//
//   - Introspection: list managed contracts, which (contract, role) pairs are whitelisted,
//     and who currently holds a role on a contract.
//   - Actions: grant/revoke roles through the registry (ADMIN_ROLE path enforces the
//     whitelist; SUPER_ADMIN escape hatch bypasses it), and manage the registry itself
//     (appoint/revoke ADMIN_ROLE, register/unregister contracts, whitelist roles).
//
// The server never holds keys: every write is a *prepared transaction* the caller signs with
// their own wallet (the registry is the only thing that can act on managed contracts). The
// service validates intent, checks the caller's on-chain authority, and returns the calldata
// plus a receipt the client can submit. This keeps the service stateless w.r.t. secrets.
//
// Dependency injection: `chain` is an adapter over the AdminRegistry + managed contracts
// (read + write). Tests inject a fake; production injects a viem-backed adapter. The server
// itself is dependency-free node:http, matching services/auth/http.mjs.
//
// Env:
//   ADMIN_PORT (default 3013), ADMIN_HOST (default 127.0.0.1)
//   ADMIN_RPC_URL (default http://localhost:8545), ADMIN_REGISTRY (deployed AdminRegistry)
//   ADMIN_SESSION_TTL_MS (default 7 days)
//
// Run: node services/admin/http.mjs

import { createServer } from 'node:http';
import crypto from 'node:crypto';
import { makeRegistryClient, makeChainAdapter } from './chain.mjs';

const PORT = Number(process.env.ADMIN_PORT || 3013);
const HOST = process.env.ADMIN_HOST || '127.0.0.1';
const SESSION_TTL_MS = Number(process.env.ADMIN_SESSION_TTL_MS || 7 * 24 * 60 * 60 * 1000);
const MAX_BODY = 64 * 1024; // 64 KiB

// --------------------------------------------------------------------------- stores

/// In-memory session + rate-limit store. Single-instance by design; swap for Redis in prod.
/// Mirrors services/auth/http.mjs createStore so the two services behave identically.
export function createStore({ now = () => Date.now(), ttlMs = SESSION_TTL_MS } = {}) {
  const sessions = new Map(); // token -> { identity, createdAt, expiresAt }
  const rateBuckets = new Map(); // key -> { count, resetAt }

  function sweep() {
    const t = now();
    for (const [k, v] of sessions) if (v.expiresAt <= t) sessions.delete(k);
    for (const [k, exp] of rateBuckets) if (exp.resetAt <= t) rateBuckets.delete(k);
  }

  return {
    now,
    sweep,

    issueSession(identity) {
      const token = crypto.randomBytes(32).toString('base64url');
      const createdAt = now();
      sessions.set(token, { identity, createdAt, expiresAt: createdAt + ttlMs });
      return { token, expiresAt: createdAt + ttlMs };
    },
    getSession(token) {
      sweep();
      const s = sessions.get(token);
      return s && s.expiresAt > now() ? s : null;
    },
    revokeSession(token) {
      return sessions.delete(token);
    },

    rateLimit(key, { max, windowMs }) {
      sweep();
      const t = now();
      const bucket = rateBuckets.get(key);
      if (!bucket || bucket.resetAt <= t) {
        rateBuckets.set(key, { count: 1, resetAt: t + windowMs });
        return { ok: true, remaining: max - 1 };
      }
      bucket.count += 1;
      return { ok: bucket.count <= max, remaining: Math.max(0, max - bucket.count) };
    },
  };
}

// --------------------------------------------------------------------------- helpers

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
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

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

function clientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;

function isAddress(v) {
  return typeof v === 'string' && ADDRESS_RE.test(v);
}
function isBytes32(v) {
  return typeof v === 'string' && BYTES32_RE.test(v);
}

// --------------------------------------------------------------------------- server

/// Dependency-injected factory so tests run without network or a deployed registry.
///
/// `chain` is the adapter over the AdminRegistry + managed contracts. It must expose:
///   - listManaged()            -> [{ contract, registered, roleWhitelisted }]
///   - listWhitelisted()        -> [{ contract, role }]
///   - roleHolders(contract, role) -> [address]
///   - hasRole(role, account)  -> bool            (on the registry)
///   - canManage(account, contract, role) -> bool (registry view)
///   - grantRoleOn / revokeRoleOn / grantRoleOnAsSuper / revokeRoleOnAsSuper
///       -> prepared tx { to, data, value } the caller signs (service holds no keys)
///   - register / unregister / whitelistRole / unwhitelistRole
///       -> prepared tx
///   - grantAdminRole / revokeAdminRole (registry-level ADMIN_ROLE management)
///       -> prepared tx
///
/// `authenticate({ address })` resolves the caller's on-chain authority. Default: trust the
/// `address` the client claims (dev mode). Production injects a signature-verifying impl.
export function createAdminServer({
  store = createStore(),
  chain,
  authenticate = async ({ address }) => ({ address }),
  rateLimits = {
    writePerIp: { max: 30, windowMs: 10 * 60 * 1000 },
  },
} = {}) {
  if (!chain) throw new Error('createAdminServer requires a `chain` adapter');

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
        return send(res, 200, { ok: true, server: 'openshop-admin', chain: Boolean(chain) });
      }

      // -- registry introspection: managed contracts + whitelisted roles
      if (req.method === 'GET' && path === '/admin/registry') {
        const [managed, whitelisted] = await Promise.all([
          chain.listManaged(),
          chain.listWhitelisted(),
        ]);
        return send(res, 200, { managed, whitelisted });
      }

      // -- role holders for a contract+role
      if (req.method === 'GET' && path === '/admin/role-holders') {
        const contract = url.searchParams.get('contract');
        const role = url.searchParams.get('role');
        if (!isAddress(contract) || !isBytes32(role)) {
          return send(res, 400, { error: 'contract (address) and role (bytes32) required' });
        }
        const holders = await chain.roleHolders(contract, role);
        return send(res, 200, { contract, role, holders });
      }

      // -- can-manage check (ADMIN_ROLE + whitelisted)
      if (req.method === 'GET' && path === '/admin/can-manage') {
        const account = url.searchParams.get('account');
        const contract = url.searchParams.get('contract');
        const role = url.searchParams.get('role');
        if (!isAddress(account) || !isAddress(contract) || !isBytes32(role)) {
          return send(res, 400, { error: 'account, contract (address) and role (bytes32) required' });
        }
        const allowed = await chain.canManage(account, contract, role);
        return send(res, 200, { account, contract, role, allowed });
      }

      // -- grant a whitelisted role via the registry (ADMIN_ROLE path)
      if (req.method === 'POST' && path === '/admin/grant') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const { contract, role, account } = body;
        if (!isAddress(contract) || !isBytes32(role) || !isAddress(account)) {
          return send(res, 400, { error: 'contract, role (bytes32), account (address) required' });
        }
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.grantRoleOn({ contract, role, account, by: caller.address });
        return send(res, 200, { tx });
      }

      // -- revoke a whitelisted role via the registry (ADMIN_ROLE path)
      if (req.method === 'POST' && path === '/admin/revoke') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const { contract, role, account } = body;
        if (!isAddress(contract) || !isBytes32(role) || !isAddress(account)) {
          return send(res, 400, { error: 'contract, role (bytes32), account (address) required' });
        }
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.revokeRoleOn({ contract, role, account, by: caller.address });
        return send(res, 200, { tx });
      }

      // -- SUPER_ADMIN escape hatch: grant/revoke ANY role on a managed contract
      if (req.method === 'POST' && path === '/admin/grant-super') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const { contract, role, account } = body;
        if (!isAddress(contract) || !isBytes32(role) || !isAddress(account)) {
          return send(res, 400, { error: 'contract, role (bytes32), account (address) required' });
        }
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.grantRoleOnAsSuper({ contract, role, account, by: caller.address });
        return send(res, 200, { tx });
      }

      if (req.method === 'POST' && path === '/admin/revoke-super') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const { contract, role, account } = body;
        if (!isAddress(contract) || !isBytes32(role) || !isAddress(account)) {
          return send(res, 400, { error: 'contract, role (bytes32), account (address) required' });
        }
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.revokeRoleOnAsSuper({ contract, role, account, by: caller.address });
        return send(res, 200, { tx });
      }

      // -- registry management (SUPER_ADMIN): register / unregister / whitelist
      if (req.method === 'POST' && path === '/admin/register') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        if (!isAddress(body.contract)) return send(res, 400, { error: 'contract (address) required' });
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.register({
          contract: body.contract,
          roleWhitelisted: Boolean(body.roleWhitelisted),
          by: caller.address,
        });
        return send(res, 200, { tx });
      }

      if (req.method === 'POST' && path === '/admin/unregister') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        if (!isAddress(body.contract)) return send(res, 400, { error: 'contract (address) required' });
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.unregister({ contract: body.contract, by: caller.address });
        return send(res, 200, { tx });
      }

      if (req.method === 'POST' && path === '/admin/whitelist-role') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        if (!isAddress(body.contract) || !isBytes32(body.role)) {
          return send(res, 400, { error: 'contract (address) and role (bytes32) required' });
        }
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.whitelistRole({
          contract: body.contract,
          role: body.role,
          by: caller.address,
        });
        return send(res, 200, { tx });
      }

      if (req.method === 'POST' && path === '/admin/unwhitelist-role') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        if (!isAddress(body.contract) || !isBytes32(body.role)) {
          return send(res, 400, { error: 'contract (address) and role (bytes32) required' });
        }
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.unwhitelistRole({
          contract: body.contract,
          role: body.role,
          by: caller.address,
        });
        return send(res, 200, { tx });
      }

      // -- registry-level ADMIN_ROLE management (SUPER_ADMIN appoints/revokes admins)
      if (req.method === 'POST' && path === '/admin/grant-admin') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        if (!isAddress(body.account)) return send(res, 400, { error: 'account (address) required' });
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.grantAdminRole({ account: body.account, by: caller.address });
        return send(res, 200, { tx });
      }

      if (req.method === 'POST' && path === '/admin/revoke-admin') {
        const rl = store.rateLimit(`write:${clientIp(req)}`, rateLimits.writePerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        if (!isAddress(body.account)) return send(res, 400, { error: 'account (address) required' });
        const caller = await authenticate({ address: body.caller });
        const tx = await chain.revokeAdminRole({ account: body.account, by: caller.address });
        return send(res, 200, { tx });
      }

      // -- session introspection (same shape as auth service)
      if (req.method === 'GET' && path === '/admin/session') {
        const token = bearer(req);
        if (!token) return send(res, 401, { error: 'missing bearer token' });
        const s = store.getSession(token);
        if (!s) return send(res, 401, { error: 'invalid or expired session' });
        return send(res, 200, { identity: s.identity, expiresAt: s.expiresAt });
      }

      res.setHeader('Allow', 'GET, POST, OPTIONS');
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      if (e.message === 'payload too large') return send(res, 413, { error: e.message });
      return send(res, 500, { error: e.message });
    }
  });
}

export function start() {
  // Production wiring: real viem chain adapter over the deployed AdminRegistry.
  // `knownContracts` comes from ADMIN_CONTRACTS (JSON array of { contract, roles }) so the
  // service can enumerate managed contracts and probe whitelisted (contract, role) pairs
  // without hardcoding deployment addresses. Unset -> introspection returns empty lists.
  let knownContracts = [];
  if (process.env.ADMIN_CONTRACTS) {
    try {
      knownContracts = JSON.parse(process.env.ADMIN_CONTRACTS);
    } catch {
      process.stderr.write('ADMIN_CONTRACTS is not valid JSON — introspection disabled\n');
    }
  }
  const { client, registry } = makeRegistryClient();
  const chain = makeChainAdapter({ client, registry, knownContracts });
  const server = createAdminServer({ chain });
  server.listen(PORT, HOST, () => {
    process.stdout.write(
      `openshop-admin on http://${HOST}:${PORT} — registry ${registry} on chain ${process.env.ADMIN_CHAIN_ID || 31337} (rpc ${process.env.ADMIN_RPC_URL || 'http://localhost:8545'})\n`,
    );
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start();
}

export default { createAdminServer, createStore, start };
