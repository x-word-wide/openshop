// BuyChat → OpenShop account recovery store.
//
// Holds the privacy-minimized profile import produced by
// `scripts/import-buychat-profiles.mjs` (phone/email exist only as SHA-256
// hashes + masked display strings — never plaintext) and the wallet bindings
// created when a returning user proves phone ownership (OTP session) and
// signs a challenge with their wallet. A legacy profile binds to exactly one
// wallet, forever; re-claiming with the same wallet is idempotent.
//
// Import file / claims file are local runtime state (gitignored) — the chain
// remains the source of truth for money; this store only maps identities.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_IMPORT_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'buychat-profiles.json',
);
export const DEFAULT_CLAIMS_PATH = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'data',
  'restore-claims.json',
);

/// Normalize a Nigerian/international phone to E.164-ish "+234…" form.
/// Accepts any common human format: "0803 123 4567", "0803-123-4567",
/// "(+234) 803 123 4567", "2348031234567", "+234 803 123 4567",
/// "8031234567", "tel:+234..." and international "+1 (555) 010-2030".
/// Returns null when the input can't be a phone number.
export function normalizePhone(raw) {
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;
  s = s.replace(/^tel:/i, '').trim();
  if (!s) return null;
  const startsPlus = s.startsWith('+');
  let digits = s.replace(/\D/g, '');
  if (!digits) return null;
  let international = startsPlus;
  if (s.startsWith('00')) {
    digits = digits.slice(2);
    international = true;
  }
  if (!digits) return null;
  // Nigerian forms → +234XXXXXXXXXX
  if (/^0\d{10}$/.test(digits)) return `+234${digits.slice(1)}`;
  if (/^2340\d{10}$/.test(digits)) return `+234${digits.slice(4)}`;
  if (/^234\d{10}$/.test(digits)) return `+${digits}`;
  if (!international && /^[789]\d{9}$/.test(digits)) return `+234${digits}`;
  if (/^\d{7,15}$/.test(digits)) return `+${digits}`;
  return null;
}

export function phoneHashOf(raw) {
  const normalized = normalizePhone(raw);
  if (!normalized) return null;
  return createHash('sha256').update(normalized).digest('hex');
}

/// "+2348031234567" -> "+234 ••• ••• 4567"
export function maskPhone(normalized) {
  if (!normalized) return null;
  const digits = normalized.replace(/\D/g, '');
  const last4 = digits.slice(-4);
  const prefix = normalized.startsWith('+234') ? '+234' : `+${digits.slice(0, Math.max(1, digits.length - 10))}`;
  return `${prefix} ••• ••• ${last4}`;
}

/// Public profile view — safe to return to any caller (no hashes, no contacts).
export function publicProfileView(p) {
  if (!p) return null;
  return {
    legacyId: p.legacyId,
    username: p.username ?? null,
    displayName: p.displayName ?? null,
    photoUrl: p.photoUrl ?? null,
    phoneMask: p.phoneMask ?? null,
    role: p.role ?? null,
    isVendor: Boolean(p.isVendor),
    verificationTier: p.verificationTier ?? null,
    kycVerified: Boolean(p.kycVerified),
    city: p.city ?? null,
    state: p.state ?? null,
    rating: p.rating ?? null,
    totalReviews: p.totalReviews ?? null,
    memberSince: p.createdAt ?? null,
    vendor: p.vendor
      ? {
          businessName: p.vendor.businessName ?? null,
          verifiedBusinessName: p.vendor.verifiedBusinessName ?? null,
          logoUrl: p.vendor.logoUrl ?? null,
          vendorType: p.vendor.vendorType ?? null,
          offersDelivery: Boolean(p.vendor.offersDelivery),
        }
      : null,
    business: p.business
      ? {
          id: p.business.id ?? null,
          name: p.business.name ?? null,
          slug: p.business.slug ?? null,
          logoUrl: p.business.logoUrl ?? null,
        }
      : null,
  };
}

export class RestoreError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function createRestoreStore({
  profiles = [],
  claimsPath = DEFAULT_CLAIMS_PATH,
  persist = true,
} = {}) {
  const byPhoneHash = new Map();
  const byLegacyId = new Map();
  for (const p of profiles) {
    byLegacyId.set(String(p.legacyId), p);
    if (p.phoneHash) byPhoneHash.set(p.phoneHash, p);
  }

  // wallet(lowercase) -> legacyId ; legacyId -> wallet(lowercase)
  const walletToLegacy = new Map();
  const legacyToWallet = new Map();
  if (persist && existsSync(claimsPath)) {
    try {
      const raw = JSON.parse(readFileSync(claimsPath, 'utf8'));
      for (const [wallet, legacyId] of Object.entries(raw.claims ?? {})) {
        walletToLegacy.set(wallet.toLowerCase(), String(legacyId));
        legacyToWallet.set(String(legacyId), wallet.toLowerCase());
      }
    } catch {
      // Corrupt claims file: start empty rather than brick recovery.
    }
  }

  function saveClaims() {
    if (!persist) return;
    const claims = Object.fromEntries(walletToLegacy);
    const tmp = `${claimsPath}.tmp`;
    writeFileSync(tmp, JSON.stringify({ claims }, null, 2));
    renameSync(tmp, claimsPath);
  }

  return {
    size: profiles.length,

    findByPhone(rawPhone) {
      const hash = phoneHashOf(rawPhone);
      return hash ? byPhoneHash.get(hash) ?? null : null;
    },

    findByPhoneHash(hash) {
      return hash ? byPhoneHash.get(hash) ?? null : null;
    },

    findByLegacyId(legacyId) {
      return byLegacyId.get(String(legacyId)) ?? null;
    },

    walletForLegacy(legacyId) {
      return legacyToWallet.get(String(legacyId)) ?? null;
    },

    legacyForWallet(wallet) {
      const legacyId = walletToLegacy.get(String(wallet).toLowerCase());
      return legacyId ? byLegacyId.get(legacyId) ?? null : null;
    },

    /// Bind a legacy profile to a wallet. Throws RestoreError with a stable
    /// `code` the HTTP layer maps to a status. Idempotent for the same pair.
    claim(legacyId, wallet) {
      const profile = byLegacyId.get(String(legacyId));
      if (!profile) throw new RestoreError('not-found', 'no imported profile for that account', 404);
      if (profile.isSuspended) {
        throw new RestoreError('suspended', 'this BuyChat account is suspended — contact support to restore it', 403);
      }
      const w = String(wallet).toLowerCase();
      const existingWallet = legacyToWallet.get(String(legacyId));
      if (existingWallet === w) return { profile, alreadyBound: true };
      if (existingWallet) {
        throw new RestoreError('already-claimed', 'this profile is already linked to a different wallet', 409);
      }
      const otherLegacy = walletToLegacy.get(w);
      if (otherLegacy) {
        throw new RestoreError('wallet-bound-elsewhere', 'this wallet is already linked to a different BuyChat profile', 409);
      }
      walletToLegacy.set(w, String(legacyId));
      legacyToWallet.set(String(legacyId), w);
      saveClaims();
      return { profile, alreadyBound: false };
    },
  };
}

/// Load the importer output if present; null when no import has been run yet.
export function loadRestoreStoreFromDisk({
  importPath = DEFAULT_IMPORT_PATH,
  claimsPath = DEFAULT_CLAIMS_PATH,
} = {}) {
  if (!existsSync(importPath)) return null;
  const data = JSON.parse(readFileSync(importPath, 'utf8'));
  return createRestoreStore({ profiles: data.profiles ?? [], claimsPath });
}
