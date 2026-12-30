// OpenShop indexer API — a dependency-free HTTP read layer over the wallet projection.
// Serves per-address NGN balances + a global activity feed + trust scores. The ledger is
// re-read on each request so a running `scan()` (see demo.mjs / run.mjs) is reflected
// immediately without a restart. Production swaps the JSON ledger for Postgres; the HTTP
// surface stays the same.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { project, balanceOf, activityFor, vendorSummary } from './projection.mjs';
import { computeTrust, trustGates } from '../trust/trust.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LEDGER = join(__dirname, 'ledger.json');
const CATALOG = join(__dirname, '..', 'data', 'buychat-catalog.json');
const CLAIMS = join(__dirname, '..', 'data', 'restore-claims.json');

/// wallet(lowercase) -> legacyId from the restore claims file.
export function loadClaims() {
  if (!existsSync(CLAIMS)) return {};
  try { return JSON.parse(readFileSync(CLAIMS, 'utf8')).claims ?? {}; } catch { return {}; }
}

/// Load the migrated BuyChat catalog (shops + products). Returns null when no
/// import has been run yet; the API then degrades to "no catalog".
export function loadCatalog() {
  if (!existsSync(CATALOG)) return null;
  return JSON.parse(readFileSync(CATALOG, 'utf8'));
}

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

/// Load raw ledger events (for the trust engine, which consumes the event stream
/// directly rather than the projection). Returns [].
export function loadEvents() {
  if (!existsSync(LEDGER)) return [];
  const ledger = JSON.parse(readFileSync(LEDGER, 'utf8'));
  return ledger.events ?? [];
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

  // Trust scores (off-chain behavioral, computed from the event stream). Read-only.
  // ?role=buyer|seller (default seller). Returns both roles' profiles + gates.
  const trust = path.match(/^\/api\/v1\/trust\/(0x[a-fA-F0-9]{40})$/);
  if (req.method === 'GET' && trust) {
    const address = trust[1];
    const role = url.searchParams.get('role') === 'buyer' ? 'buyer' : 'seller';
    const events = loadEvents();
    const profile = computeTrust(events, address, role);
    return send(res, 200, {
      address,
      role,
      profile,
      gates: trustGates(profile),
    });
  }

  // Vendor dashboard (BuyChat 3.0 plan P2 §6): deals where the address is the seller,
  // plus revenue/order aggregates. Read-only, derived from the projection.
  const vendor = path.match(/^\/api\/v1\/vendor\/(0x[a-fA-F0-9]{40})$/);
  if (req.method === 'GET' && vendor) {
    const { projection } = loadProjection();
    return send(res, 200, vendorSummary(projection, vendor[1]));
  }

  // The connected wallet's own BuyChat business (if it claimed by OTP): only
  // that shop + its products. Everything else stays hidden from the front.
  if (req.method === 'GET' && path === '/api/v1/me') {
    const wallet = (url.searchParams.get('wallet') ?? '').toLowerCase();
    if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return send(res, 400, { error: 'valid wallet address required' });
    const catalog = loadCatalog();
    const legacyId = loadClaims()[wallet];
    const shop = legacyId ? (catalog?.shops ?? []).find((s) => s.ownerId === legacyId) ?? null : null;
    return send(res, 200, {
      bound: Boolean(legacyId),
      legacyId: legacyId ?? null,
      shop,
      products: shop ? (catalog?.products ?? []).filter((p) => p.shopId === shop.id) : [],
    });
  }

  // Migrated BuyChat catalog (shops + products from the pg_dump backup).
  // Read-only; re-read on each request, same as the ledger.
  if (req.method === 'GET' && path === '/api/v1/shops') {
    const catalog = loadCatalog();
    return send(res, 200, { shops: catalog?.shops ?? [], count: catalog?.shops.length ?? 0, source: catalog?.source ?? null, importedAt: catalog?.importedAt ?? null });
  }
  if (req.method === 'GET' && path === '/api/v1/products') {
    const catalog = loadCatalog();
    const products = (catalog?.products ?? []).filter((p) => {
      if (url.searchParams.get('shop') && p.shopId !== url.searchParams.get('shop')) return false;
      if (url.searchParams.get('category') && p.categorySlug !== url.searchParams.get('category')) return false;
      if (url.searchParams.get("state") && p.state !== url.searchParams.get("state")) return false;
      const q = url.searchParams.get('q')?.toLowerCase();
      if (q && !(p.title ?? '').toLowerCase().includes(q) && !(p.description ?? '').toLowerCase().includes(q)) return false;
      return true;
    });
    return send(res, 200, { products, count: products.length, source: catalog?.source ?? null, importedAt: catalog?.importedAt ?? null });
  }
  const shopOne = path.match(/^\/api\/v1\/shops\/([^/]+)$/);
  if (req.method === 'GET' && shopOne) {
    const catalog = loadCatalog();
    const shop = (catalog?.shops ?? []).find((s) => s.id === shopOne[1]);
    if (!shop) return send(res, 404, { error: 'shop not found' });
    return send(res, 200, { shop, products: (catalog?.products ?? []).filter((p) => p.shopId === shop.id) });
  }
  const productOne = path.match(/^\/api\/v1\/products\/([^/]+)$/);
  if (req.method === 'GET' && productOne) {
    const catalog = loadCatalog();
    const product = (catalog?.products ?? []).find((p) => p.id === productOne[1]);
    if (!product) return send(res, 404, { error: 'product not found' });
    const shop = product.shopId ? (catalog?.shops ?? []).find((s) => s.id === product.shopId) : null;
    return send(res, 200, { product, shop: shop ?? null });
  }

  if (req.method === 'GET' && path === '/api/v1/categories') {
    const catalog = loadCatalog();
    const counts = new Map();
    for (const p of catalog?.products ?? []) {
      if (!p.categoryName) continue;
      counts.set(p.categoryName, (counts.get(p.categoryName) ?? 0) + 1);
    }
    const categories = Array.from(counts, ([name, count]) => ({
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      count,
    })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return send(res, 200, { categories, count: categories.length });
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

export default { loadProjection, loadEvents, handle, startServer };
