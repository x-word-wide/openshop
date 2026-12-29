#!/usr/bin/env node
// Import BuyChat shops + products from a pg_dump backup (.sql.gz or plain .sql)
// into OpenShop's catalog store (services/data/buychat-catalog.json — gitignored
// runtime state, served by services/indexer/server.mjs).
//
// Reads: businesses (shops), listings (products), categories, users (owner
// handles only — no phone/email). Deliberately NOT imported: bank details, tax
// ids, GPS coordinates, balances, sessions — see docs/GAPS.md §8 and
// scripts/import-buychat-profiles.mjs.
//
// Only listings that are is_active AND is_available with a price > 0 are
// imported (the rest are dead/sourced placeholders). Prices are converted to
// integer kobo with string arithmetic — never floats.
//
// Usage: node scripts/import-buychat-catalog.mjs [dumpPath] [outPath]

import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGET_TABLES = new Set(['businesses', 'listings', 'categories', 'users']);

export const DEFAULT_DUMP = join(homedir(), 'BuyChatBackups', 'db', 'buychat_2026-12-02_0300.sql.gz');
export const DEFAULT_OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'services', 'data', 'buychat-catalog.json');

function pgUnescape(field) {
  if (field === '\\N') return null;
  return field.replace(/\\(.)/g, (_, ch) => ({ t: '\t', n: '\n', r: '\r', '\\': '\\' })[ch] ?? ch);
}

function isTrue(v) { return v === 't' || v === 'true'; }

function strOrNull(v, { max = 500 } = {}) {
  if (v == null) return null;
  const s = String(v).trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function numOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/// '110000.00' -> '11000000' (kobo, decimal string). String arithmetic only.
export function nairaToKoboString(v) {
  if (v == null || v === '') return null;
  const [whole, frac = ''] = String(v).trim().split('.');
  if (!/^\d+$/.test(whole)) return null;
  return (BigInt(whole) * 100n + BigInt((frac + '00').slice(0, 2))).toString();
}

/// Postgres array literal '{a,b}' -> ['a','b']; '{}' -> [].
function pgArray(v) {
  if (v == null || v === '' || v === '{}') return [];
  const inner = v.startsWith('{') && v.endsWith('}') ? v.slice(1, -1) : v;
  if (!inner) return [];
  return inner.split(',').map((s) => s.replace(/^"(.*)"$/, '$1'));
}

/// Stream a pg_dump SQL (optionally gzipped) and collect the target tables'
/// rows as { columnName: stringValue } objects.
export async function collectFromDump(dumpPath) {
  const raw = createReadStream(dumpPath);
  const input = dumpPath.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
  const rl = createInterface({ input, crlfDelay: Infinity });

  const tables = { businesses: [], listings: [], categories: [], users: [] };
  let current = null;

  for await (const line of rl) {
    if (!current) {
      if (!line.startsWith('COPY ')) continue;
      const m = line.match(/^COPY (?:public\.)?"?(\w+)"? \((.+)\) FROM stdin;$/);
      current = m && TARGET_TABLES.has(m[1]) ? { table: m[1], cols: m[2].split(',').map((c) => c.trim()) } : { table: null, cols: [] };
      continue;
    }
    if (line === '\\.') { current = null; continue; }
    if (!current.table) continue;
    const fields = line.split('\t').map(pgUnescape);
    const row = {};
    current.cols.forEach((col, i) => { row[col] = fields[i] ?? null; });
    tables[current.table].push(row);
  }
  return tables;
}

/// Build the shop/product catalog from collected rows. Pure — tested on fixtures.
export function buildCatalog({ businesses, listings, categories, users }) {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const userById = new Map(users.map((u) => [u.id, u]));

  const products = [];
  for (const l of listings) {
    if (!isTrue(l.is_active) || !isTrue(l.is_available)) continue;
    const priceKobo = nairaToKoboString(l.price);
    if (!priceKobo || BigInt(priceKobo) <= 0n) continue;
    const cat = l.category_id ? catById.get(l.category_id) : null;
    products.push({
      id: l.id,
      shopId: l.business_id ?? null,
      providerId: l.provider_id ?? null,
      categoryId: l.category_id ?? null,
      categoryName: cat ? strOrNull(cat.name, { max: 80 }) : null,
      categorySlug: cat ? strOrNull(cat.slug, { max: 80 }) : null,
      type: strOrNull(l.type, { max: 32 }),
      kind: strOrNull(l.kind, { max: 32 }),
      title: strOrNull(l.title, { max: 200 }),
      description: strOrNull(l.description),
      priceKobo,
      originalPriceKobo: nairaToKoval(l.original_price),
      pricingType: strOrNull(l.pricing_type, { max: 32 }),
      images: pgArray(l.images),
      inventoryCount: numOrNull(l.inventory_count),
      sku: strOrNull(l.sku, { max: 80 }),
      city: strOrNull(l.city, { max: 64 }),
      state: strOrNull(l.state, { max: 64 }),
      totalSold: numOrNull(l.total_sold),
      avgRating: numOrNull(l.avg_rating),
      isAvailable: true,
      isActive: true,
      sourceType: strOrNull(l.source_type, { max: 32 }),
      externalPlatform: strOrNull(l.external_platform, { max: 32 }),
      sourceUrl: strOrNull(l.source_url, { max: 500 }),
      createdAt: strOrNull(l.created_at, { max: 40 }),
      updatedAt: strOrNull(l.updated_at, { max: 40 }),
    });
  }

  const countByShop = new Map();
  for (const p of products) if (p.shopId) countByShop.set(p.shopId, (countByShop.get(p.shopId) ?? 0) + 1);

  const shops = businesses.filter((b) => isTrue(b.is_active)).map((b) => {
    const owner = b.owner_id ? userById.get(b.owner_id) : null;
    return {
      id: b.id,
      name: strOrNull(b.name, { max: 160 }),
      slug: strOrNull(b.slug, { max: 120 }),
      ownerId: b.owner_id ?? null,
      ownerHandle: owner ? strOrNull(owner.username, { max: 64 }) : null,
      description: strOrNull(b.description),
      city: strOrNull(b.city, { max: 64 }),
      state: strOrNull(b.state, { max: 64 }),
      logoUrl: strOrNull(b.logo_url, { max: 500 }),
      bannerUrl: strOrNull(b.banner_url, { max: 500 }),
      verificationStatus: strOrNull(b.verification_status, { max: 32 }),
      productCount: countByShop.get(b.id) ?? 0,
      createdAt: strOrNull(b.created_at, { max: 40 }),
    };
  }).sort((a, b2) => (b2.productCount - a.productCount) || String(a.name ?? '').localeCompare(String(b2.name ?? '')));

  return { shops, products };
}

function nairaToKoval(v) { return nairaToKoboString(v); }

export function summarize(catalog) {
  return {
    shops: catalog.shops.length,
    products: catalog.products.length,
    withImages: catalog.products.filter((p) => p.images.length > 0).length,
    native: catalog.products.filter((p) => p.sourceType === 'native').length,
    sourced: catalog.products.filter((p) => p.sourceType === 'sourced').length,
  };
}

async function main() {
  const dumpPath = process.argv[2] ?? DEFAULT_DUMP;
  const outPath = process.argv[3] ?? DEFAULT_OUT;
  const tables = await collectFromDump(dumpPath);
  const catalog = buildCatalog(tables);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(
    { source: dumpPath.split('/').pop(), importedAt: new Date().toISOString(), ...catalog },
    null, 2,
  ));
  process.stdout.write(`${JSON.stringify({ out: outPath, ...summarize(catalog) }, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { process.stderr.write(`import failed: ${e.message}\n`); process.exit(1); });
}
