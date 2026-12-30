// BuyChat → OpenShop account recovery client.
//
// A returning BuyChat user proves their phone number with the existing OTP
// sign-in (auth service), then signs a server-issued challenge with their
// connected wallet. The auth service binds the legacy profile to that wallet
// permanently - see services/restore/store.mjs. Profile data returned here is
// the privacy-minimized import (no balances, bank details, or raw contacts).

import { AUTH_URL } from "./auth";

export type RestoredProfile = {
  legacyId: string;
  username: string | null;
  displayName: string | null;
  photoUrl: string | null;
  phoneMask: string | null;
  role: string | null;
  isVendor: boolean;
  verificationTier: string | null;
  kycVerified: boolean;
  city: string | null;
  state: string | null;
  rating: number | null;
  totalReviews: number | null;
  memberSince: string | null;
  vendor: {
    businessName: string | null;
    verifiedBusinessName: string | null;
    logoUrl: string | null;
    vendorType: string | null;
    offersDelivery: boolean;
  } | null;
  business: {
    name: string | null;
    slug: string | null;
    logoUrl: string | null;
  } | null;
};

export type RestoreMe = {
  found: boolean;
  bound?: boolean;
  boundToYou?: boolean;
  suspended?: boolean;
  profile?: RestoredProfile | null;
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${AUTH_URL}${path}`, {
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
    ...init,
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) {
    throw new Error(json?.error ?? `restore request failed (${res.status})`);
  }
  return json;
}

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}` };
}

/// Pre-OTP lookup: "do we have a BuyChat profile for this number?" - masked
/// response only (first-name initial + masked phone), rate-limited server-side.
export async function restoreLookup(phone: string): Promise<{
  found: boolean;
  maskedName?: string;
  phoneMask?: string | null;
  isVendor?: boolean;
  city?: string | null;
  claimed?: boolean;
  suspended?: boolean;
}> {
  return call("/restore/lookup", {
    method: "POST",
    body: JSON.stringify({ phone }),
  });
}

/// Resolve the profile for a phone-verified session. `wallet` (optional)
/// annotates whether the profile is already bound to that wallet.
export async function restoreMe(token: string, wallet?: string | null): Promise<RestoreMe> {
  const qs = wallet ? `?wallet=${encodeURIComponent(wallet)}` : "";
  return call<RestoreMe>(`/restore/me${qs}`, { headers: authHeaders(token) });
}

/// Public reverse lookup: which restored profile (if any) is bound to a wallet?
export async function fetchRestoredByWallet(
  wallet: string,
): Promise<RestoredProfile | null> {
  try {
    const res = await call<{ bound: boolean; profile: RestoredProfile | null }>(
      `/restore/by-wallet?wallet=${encodeURIComponent(wallet)}`,
    );
    return res.bound ? res.profile : null;
  } catch {
    return null; // restore service offline / not configured - chip just hides
  }
}

export type RestoreChallenge =
  | { alreadyBound: true; profile: RestoredProfile }
  | { nonce: string; message: string; expiresInMs: number };

export async function restoreChallenge(
  token: string,
  wallet: string,
): Promise<RestoreChallenge> {
  return call<RestoreChallenge>(`/restore/challenge?wallet=${encodeURIComponent(wallet)}`, {
    headers: authHeaders(token),
  });
}

export async function claimRestore(
  token: string,
  nonce: string,
  signature: string,
): Promise<{ alreadyBound: boolean; profile: RestoredProfile }> {
  return call("/restore/claim", {
    method: "POST",
    headers: authHeaders(token),
    body: JSON.stringify({ nonce, signature }),
  });
}

const RESTORED_KEY = "openshop.restoredProfile";

export function persistRestoredProfile(profile: RestoredProfile): void {
  try {
    localStorage.setItem(RESTORED_KEY, JSON.stringify(profile));
  } catch {
    /* private mode / SSR */
  }
}

export function readPersistedRestoredProfile(): RestoredProfile | null {
  try {
    const raw = localStorage.getItem(RESTORED_KEY);
    return raw ? (JSON.parse(raw) as RestoredProfile) : null;
  } catch {
    return null;
  }
}
