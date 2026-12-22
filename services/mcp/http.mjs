#!/usr/bin/env node
// OpenShop BYO-AI MCP server — remote HTTP transport (dependency-free).
//
// Exposes the same deterministic tools as the stdio server over POST /mcp using JSON-RPC
// 2.0, so remote connectors (Claude.ai, ChatGPT, custom agents) can reach it.
//
// Security:
//   - If OPENSHOP_AGENT_TOKEN is set, every request must carry `Authorization: Bearer <token>`.
//   - If it is NOT set, the server refuses to bind to a non-loopback host.
//   - This server holds no keys and sends no transactions; the on-chain PolicyAdapter and
//     the user's own wallet signature remain the enforcement gate.
//
// Run: OPENSHOP_AGENT_TOKEN=… MCP_PORT=3011 node services/mcp/http.mjs

import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { handleRequest, TOOLS } from './server.mjs';
import { AgreementSession } from '../chat/tools.mjs';
import { resolveHandle } from '../chat/resolve.mjs';
import { readAgreement } from '../chat/chain.mjs';
import { createSecurityGate, createFileAuditLog } from './security-gate.mjs';

const PORT = Number(process.env.MCP_PORT || 3011);
const HOST = process.env.MCP_HOST || '127.0.0.1';
const TOKEN = process.env.OPENSHOP_AGENT_TOKEN || '';
const MAX_BODY = 1024 * 1024; // 1 MiB

function isLoopback(host) {
  return host === '127.0.0.1' || host === '::1' || host === 'localhost';
}

function tokenOk(req) {
  if (!TOKEN) return true; // loopback-only enforced at startup
  const header = req.headers.authorization || '';
  const got = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(got);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id');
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

export function createMcpServer({ session = new AgreementSession(), resolve = resolveHandle, getAgreement = readAgreement, gate = null } = {}) {
  const deps = { session, resolveHandle: resolve, getAgreement, gate };
  return createServer(async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    if (req.url === '/healthz') {
      return send(res, 200, { ok: true, server: 'openshop-agent', tools: TOOLS.length });
    }
    if (req.method === 'GET' && (req.url === '/mcp' || req.url === '/')) {
      res.setHeader('Allow', 'POST, OPTIONS');
      return send(res, 405, { error: 'use POST for JSON-RPC' });
    }
    if (req.method !== 'POST' || (req.url !== '/mcp' && req.url !== '/')) {
      return send(res, 404, { error: 'not found' });
    }
    if (!tokenOk(req)) {
      return send(res, 401, { error: 'unauthorized' });
    }

    let raw;
    try {
      raw = await readBody(req);
    } catch (e) {
      return send(res, 413, { error: e.message });
    }

    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
    }

    try {
      if (Array.isArray(payload)) {
        const out = [];
        for (const item of payload) {
          const r = await handleRequest(item, deps);
          if (r) out.push(r);
        }
        return send(res, out.length ? 200 : 202, out);
      }
      const result = await handleRequest(payload, deps);
      if (!result) {
        res.writeHead(202);
        return res.end();
      }
      return send(res, 200, result);
    } catch (e) {
      return send(res, 500, { jsonrpc: '2.0', id: payload?.id ?? null, error: { code: -32603, message: e.message } });
    }
  });
}

export function start() {
  if (!TOKEN && !isLoopback(HOST)) {
    throw new Error(
      'refusing to bind a public MCP endpoint without OPENSHOP_AGENT_TOKEN — set a token or use MCP_HOST=127.0.0.1',
    );
  }
  // Security gate enabled by default (BuyChat 3.0 plan P1 §4): deny-by-default +
  // confirm-gate for money ops + append-only audit log. Set MCP_AUDIT_LOG=off to disable.
  const auditPath = process.env.MCP_AUDIT_LOG ?? new URL('./audit.jsonl', import.meta.url).pathname;
  const gate =
    process.env.MCP_AUDIT_LOG === 'off'
      ? null
      : createSecurityGate({ auditLog: createFileAuditLog(auditPath) });
  const server = createMcpServer({ gate });
  server.listen(PORT, HOST, () => {
    const auth = TOKEN ? 'bearer token required' : 'loopback only (no token set)';
    process.stdout.write(`openshop-agent MCP on http://${HOST}:${PORT}/mcp — ${auth}\n`);
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start();
}

export default { createMcpServer, start };
