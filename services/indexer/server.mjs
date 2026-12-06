// OpenShop indexer API — a dependency-free HTTP read layer over the wallet projection.
// Serves per-address NGN balances + a global activity feed. The ledger is re-read on each
// request so a running `scan()` (see demo.mjs / run.mjs) is reflected immediately without
// a restart. Production swaps the JSON ledger for Postgres; the HTTP surface stays the same.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { project, balanceOf, activityFor } from './projection.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LEDGER = join(__dirname, 'ledger.json');

/// Load + project the ledger. Returns { projection, scannedTo, eventCount }.
export function loadProjection() {
  if (!existsSync(LEDGER)) return { projection: project([]), scannedTo: '0', eventCount: 0 };
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  return {
    projection: project(ledger.events ?? []),
    scannedTo: ledger.scannedTo ?? '0',
    eventCount: (ledger.events ?? []).length,
  };
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function send(res, status, body) {
  json(res, status, body);
}

/// Handle one HTTP request; returns nothing (writes to `res`). Pure over `loadProjection`.
export function handle(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const path = url.pathname;

  if (req.method === 'GET' && path === '/healthz') {
    const { scannedTo, eventCount } = loadProjection();
    return send(res, 200, { ok: true, scannedTo, eventCount });
  }

  if (req.method === 'GET' && path === '/api/v1/activity') {
    const { projection } = loadProjection();
    const limit = Number(url.searchParams.get('limit') ?? 50);
    const address = url.searchParams.get('address');
    return send(res, 200, { activity: activityFor(projection, { address, limit }) });
  }

  const wallet = path.match(/^\/api\/v1\/wallet\/(0x[a-fA-F0-9]{40})$/);
  if (req.method === 'GET' && wallet) {
    const { projection } = loadProjection();
    const address = wallet[1];
    return send(res, 200, {
      address,
      balance: balanceOf(projection, address),
      activity: activityFor(projection, { address, limit: Number(url.searchParams.get('limit') ?? 50) }),
    });
  }

  return send(res, 404, { error: 'not found' });
}

/// Start the HTTP server. Returns the server (call `.close()` to stop).
export function startServer(port = 3007) {
  const server = http.createServer((req, res) => {
    try {
      handle(req, res);
    } catch (err) {
      send(res, 500, { error: err.message });
    }
  });
  server.listen(port);
  return server;
}

export default { loadProjection, handle, startServer };
