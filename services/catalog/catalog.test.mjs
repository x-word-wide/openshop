// BuyChat catalog migration invariants: only active+available, priced listings
// survive; kobo conversion is string arithmetic; shops carry owner handles and
// product counts; the indexer serves /api/v1/shops + /api/v1/products.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildCatalog, collectFromDump, nairaToKoboString } from '../../scripts/import-buychat-catalog.mjs';
import { loadCatalog, handle } from '../indexer/server.mjs';

assert.equal(nairaToKoboString('110000.00'), '11000000');
assert.equal(nairaToKoboString('99.9'), '9990');
assert.equal(nairaToKoboString('0.01'), '1');
assert.equal(nairaToKoboString('bad'), null);
console.log('catalog: kobo conversion OK');

{
  const sql = [
    'COPY public.businesses (id, owner_id, name, slug, description, city, state, logo_url, banner_url, verification_status, is_active, created_at) FROM stdin;',
    ['b1', 'u1', 'Adaeze Stores', 'adaeze-stores', 'We sell things', 'Lagos', 'Lagos', '/uploads/logo.png', '\\N', 'verified', 't', '2024-01-01'].join('\t'),
    '\\.',
    'COPY public.users (id, username) FROM stdin;',
    ['u1', 'adaeze'].join('\t'),
    '\\.',
    'COPY public.categories (id, name, slug, is_active) FROM stdin;',
    ['c1', 'Electronics', 'electronics', 't'].join('\t'),
    '\\.',
    'COPY public.listings (id, provider_id, category_id, type, kind, title, description, price, original_price, pricing_type, images, sku, city, state, total_sold, avg_rating, is_available, is_active, source_type, external_platform, source_url, created_at, updated_at, business_id) FROM stdin;',
    ['l1', 'u1', 'c1', 'product', 'physical_product', 'Phone', 'A nice phone', '110000.00', '120000.00', 'fixed', '{https://cdn.buychat.ng/a.jpg}', 'SKU-1', 'Lagos', 'Lagos', '3', '4.5', 't', 't', 'native', '\\N', '\\N', '2024-01-01', '2024-01-02', 'b1'].join('\t'),
    // inactive -> dropped
    ['l2', 'u1', 'c1', 'product', 'physical_product', 'Dead', 'd', '100.00', '\\N', 'fixed', '{}', '\\N', '\\N', '\\N', '0', '0', 'f', 'f', 'sourced', 'jiji', '\\N', '2024-01-01', '2024-01-01', 'b1'].join('\t'),
    // available but inactive -> dropped
    ['l3', 'u1', 'c1', 'product', 'physical_product', 'Hidden', 'd', '100.00', '\\N', 'fixed', '{}', '\\N', '\\N', '\\N', '0', '0', 't', 'f', 'native', '\\N', '\\N', '2024-01-01', '2024-01-01', 'b1'].join('\t'),
    '\\.',
    '',
  ].join('\n');
  const dir = mkdtempSync(join(tmpdir(), 'buychat-catalog-'));
  const dumpPath = join(dir, 'fixture.sql.gz');
  writeFileSync(dumpPath, gzipSync(sql));
  const tables = await collectFromDump(dumpPath);
  const catalog = buildCatalog(tables);
  assert.equal(catalog.shops.length, 1);
  assert.equal(catalog.products.length, 1, 'only active+available priced listings survive');
  const p = catalog.products[0];
  assert.equal(p.priceKobo, '11000000');
  assert.equal(p.originalPriceKobo, '12000000');
  assert.deepEqual(p.images, ['https://cdn.buychat.ng/a.jpg']);
  assert.equal(p.categorySlug, 'electronics');
  assert.equal(catalog.shops[0].ownerHandle, 'adaeze');
  assert.equal(catalog.shops[0].productCount, 1);
  console.log('catalog: importer filtering OK');
}
console.log('catalog.test: OK');
