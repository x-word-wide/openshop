#!/usr/bin/env node
// Import BuyChat user profiles from a pg_dump backup (.sql.gz or plain .sql)
// into OpenShop's privacy-minimized restore store
// (services/data/buychat-profiles.json — gitignored runtime state).
//
// Only identity/profile tables are read: users, vendor_profiles, businesses,
// verified_identities (existence only), favorites + favorite_listings (counts
// only). Deliberately NOT imported: wallet/coin balances (existence flag only,
// for manual reconciliation), bank details, tax ids, exact GPS coordinates,
// addresses, sessions/tokens, messages, telemetry — see docs/GAPS.md §8.
//
// Phone numbers and emails are stored ONLY as SHA-256 hashes + masked display
// strings (see services/restore/store.mjs). The summary printed to stdout
// contains counts only — never personal data.
//
// Usage: node scripts/import-buychat-profiles.mjs [dumpPath] [outPath]

import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePhone, maskPhone } from '../services/restore/store.mjs';

const TARGET_TABLES = new Set([
  'users',
  'vendor_profiles',
  'businesses',
  'verified_identities',
  'favorites',
  'favorite_listings',
]);

export const DEFAULT_DUMP = join(homedir(), 'BuyChatBackups', 'db', 'buychat_2026-12-02_0300.sql.gz');
export const DEFAULT_OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'services', 'data', 'buychat-profiles.json');

function pgUnescape(field) {
  if (field === '\\N') return null;
  return field.replace(/\\(.)/g, (_, ch) => ({ t: '\t', n: '\n', r: '\r', '\\': '\\' })[ch] ?? ch);
}

function isTrue(v) {
  return v === 't' || v === 'true';
}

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

/// Stream a pg_dump SQL (optionally gzipped) and collect the target tables'
/// rows as { columnName: stringValue } objects. Other COPY blocks are skipped
/// line-by-line without materializing their data.
export async function collectFromDump(dumpPath) {
  const raw = createReadStream(dumpPath);
  const input = dumpPath.endsWith('.gz') ? raw.pipe(createGunzip()) : raw;
  const rl = createInterface({ input, crlfDelay: Infinity });

  const tables = {
    users: [],
    vendor_profiles: [],
    businesses: [],
    verified_identities: [],
    favorites: [],
    favorite_listings: [],
  };
  let current = null; // { table, cols } while inside a COPY block

  for await (const line of rl) {
    if (!current) {
      if (!line.startsWith('COPY ')) continue;
      const m = line.match(/^COPY (?:public\.)?"?(\w+)"? \((.+)\) FROM stdin;$/);
      if (m && TARGET_TABLES.has(m[1])) {
        current = { table: m[1], cols: m[2].split(',').map((c) => c.trim()) };
      } else {
        current = { table: null, cols: [] }; // skip block
      }
      continue;
    }
    if (line === '\\.') {
      current = null;
      continue;
    }
    if (!current.table) continue;
    const fields = line.split('\t').map(pgUnescape);
    const row = {};
    current.cols.forEach((col, i) => {
      row[col] = fields[i] ?? null;
    });
    tables[current.table].push(row);
  }
  return tables;
}

/// Build privacy-minimized restore profiles from collected rows. Pure — the
/// importer test feeds it fixtures.
export function buildProfiles({ users, vendor_profiles, businesses, verified_identities, favorites, favorite_listings }) {
  const vendorByUser = new Map();
  for (const v of vendor_profiles) {
    if (v.user_id && !vendorByUser.has(v.user_id)) vendorByUser.set(v.user_id, v);
  }
  const businessById = new Map();
  const businessByOwner = new Map();
  for (const b of businesses) {
    if (b.id) businessById.set(b.id, b);
    if (b.owner_id && !businessByOwner.has(b.owner_id)) businessByOwner.set(b.owner_id, b);
  }
  const verifiedUserIds = new Set(
    verified_identities.map((r) => r.user_id).filter(Boolean),
  );
  const favCounts = new Map();
  for (const r of favorites) if (r.user_id) favCounts.set(r.user_id, (favCounts.get(r.user_id) ?? 0) + 1);
  const favListingCounts = new Map();
  for (const r of favorite_listings) if (r.user_id) favListingCounts.set(r.user_id, (favListingCounts.get(r.user_id) ?? 0) + 1);

  const profiles = users.map((u) => {
    const normalizedPhone = normalizePhone(u.phone);
    const phoneHash = normalizedPhone
      ? createHash('sha256').update(normalizedPhone).digest('hex')
      : null;
    const email = strOrNull(u.email, { max: 254 })?.toLowerCase() ?? null;
    const emailHash = email ? createHash('sha256').update(email).digest('hex') : null;
    const emailMask = email && email.includes('@')
      ? `${email[0]}•••@${email.split('@')[1]}`
      : null;
    const displayName =
      [u.first_name, u.middle_name, u.last_name].map((s) => strOrNull(s)).filter(Boolean).join(' ') || null;
    const vendorRow = vendorByUser.get(u.id) ?? null;
    const businessRow =
      (u.active_business_id && businessById.get(u.active_business_id)) ||
      businessByOwner.get(u.id) ||
      null;
    return {
      legacyId: String(u.id),
      username: strOrNull(u.username, { max: 64 }),
      displayName,
      firstNameInitial: strOrNull(u.first_name, { max: 1 })?.toUpperCase() ?? null,
      photoUrl: strOrNull(u.photo_url, { max: 500 }),
      phoneHash,
      phoneMask: maskPhone(normalizedPhone),
      phoneVerified: isTrue(u.phone_verified),
      emailHash,
      emailMask,
      role: strOrNull(u.role, { max: 32 }),
      activeRole: strOrNull(u.active_role, { max: 32 }),
      isVendor: isTrue(u.is_vendor),
      isDispatcher: isTrue(u.is_dispatcher),
      isPartner: isTrue(u.is_partner),
      verificationTier: strOrNull(u.verification_tier, { max: 32 }),
      kycVerified: verifiedUserIds.has(u.id),
      city: strOrNull(u.city, { max: 64 }),
      state: strOrNull(u.state, { max: 64 }),
      createdAt: strOrNull(u.created_at, { max: 40 }),
      isSuspended: isTrue(u.is_suspended),
      isGuest: isTrue(u.is_guest),
      // Existence only — custodial BuyChat balances are reconciled manually,
      // never carried into OpenShop wallet money.
      hasLegacyBalance: (numOrNull(u.wallet_balance) ?? 0) > 0 || (numOrNull(u.coin_balance) ?? 0) > 0,
      rating: numOrNull(u.rating),
      totalReviews: numOrNull(u.total_reviews),
      favoritesCount: favCounts.get(u.id) ?? 0,
      favoriteListingsCount: favListingCounts.get(u.id) ?? 0,
      vendor: vendorRow
        ? {
            businessName: strOrNull(vendorRow.business_name, { max: 160 }),
            businessDescription: strOrNull(vendorRow.business_description),
            serviceTypes: strOrNull(vendorRow.service_types),
            logoUrl: strOrNull(vendorRow.logo_url, { max: 500 }),
            bannerUrl: strOrNull(vendorRow.banner_url, { max: 500 }),
            vendorType: strOrNull(vendorRow.vendor_type, { max: 64 }),
            verifiedBusinessName: strOrNull(vendorRow.verified_business_name, { max: 160 }),
            businessVerifiedAt: strOrNull(vendorRow.business_verified_at, { max: 40 }),
            isAvailable: isTrue(vendorRow.is_available),
            offersDelivery: isTrue(vendorRow.offers_delivery),
          }
        : null,
      business: businessRow
        ? {
            id: businessRow.id ?? null,
            name: strOrNull(businessRow.name, { max: 160 }),
            slug: strOrNull(businessRow.slug, { max: 120 }),
            city: strOrNull(businessRow.city, { max: 64 }),
            state: strOrNull(businessRow.state, { max: 64 }),
            logoUrl: strOrNull(businessRow.logo_url, { max: 500 }),
            bannerUrl: strOrNull(businessRow.banner_url, { max: 500 }),
            verificationStatus: strOrNull(businessRow.verification_status, { max: 32 }),
            isActive: isTrue(businessRow.is_active),
          }
        : null,
    };
  });
  return profiles;
}

export function summarize(profiles) {
  return {
    users: profiles.length,
    withPhone: profiles.filter((p) => p.phoneHash).length,
    phoneVerified: profiles.filter((p) => p.phoneVerified).length,
    vendors: profiles.filter((p) => p.vendor || p.isVendor).length,
    withBusiness: profiles.filter((p) => p.business).length,
    kycVerified: profiles.filter((p) => p.kycVerified).length,
    suspended: profiles.filter((p) => p.isSuspended).length,
    guests: profiles.filter((p) => p.isGuest).length,
    hasLegacyBalance: profiles.filter((p) => p.hasLegacyBalance).length,
  };
}

async function main() {
  const dumpPath = process.argv[2] ?? DEFAULT_DUMP;
  const outPath = process.argv[3] ?? DEFAULT_OUT;
  const tables = await collectFromDump(dumpPath);
  const profiles = buildProfiles(tables);
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(
    outPath,
    JSON.stringify(
      { source: dumpPath.split('/').pop(), importedAt: new Date().toISOString(), profiles },
      null,
      2,
    ),
  );
  process.stdout.write(`${JSON.stringify({ out: outPath, ...summarize(profiles) }, null, 2)}\n`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    process.stderr.write(`import failed: ${e.message}\n`);
    process.exit(1);
  });
}
