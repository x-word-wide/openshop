"use client";

import { useEffect, useState } from "react";

/// Client hooks for the OpenShop trust engine (off-chain behavioral scoring).
/// These poll the indexer HTTP API's /api/v1/trust endpoint and degrade gracefully
/// when it isn't running — the UI falls back to a neutral "no history" state, so the
/// app still builds and renders without the service up.
///
/// Trust is read-only: it never moves money and never replaces the on-chain
/// ReputationStake bond. It is a display + gate check only.

export type TrustDimensions = {
  completion: number; // 0–100, higher = more deals completed in this party's favor
  disputes: number; // 0–100, higher = fewer disputes
  responsiveness: number; // 0–100, higher = faster dispute resolution
  volume: number; // 0–100, higher = more experience
};

export type TrustProfile = {
  address: string;
  role: "buyer" | "seller";
  overall: number; // 0–100
  dimensions: TrustDimensions;
  smoothed: number; // 0–100, EMA-smoothed across deals
  deals: number;
  disputedDeals: number;
  settledDeals: number;
  refundedDeals: number;
};

export type TrustGates = {
  instantCheckout: boolean;
  depositMultiplierBps: number; // 0 = no deposit, 10000 = 1.0x
  reason: string;
};

export type TrustResult = {
  address: string;
  role: "buyer" | "seller";
  profile: TrustProfile;
  gates: TrustGates;
};

const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL ?? "";

/// Fetch the trust profile for an address (seller role by default).
/// Returns null when the service isn't configured or the request fails — callers
/// must treat null as "no trust data" and render a neutral state.
export function useTrust(address: string | undefined, role: "buyer" | "seller" = "seller") {
  const [result, setResult] = useState<TrustResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address || !INDEXER_URL) {
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);

    fetch(`${INDEXER_URL}/api/v1/trust/${address}?role=${role}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        setResult(data as TrustResult);
      })
      .catch((err) => {
        setError(err.message);
        setResult(null);
      })
      .finally(() => setLoading(false));
  }, [address, role]);

  return { result, loading, error };
}

/// Format a deposit multiplier (bps) as a human-readable string.
/// 0 bps → "No deposit", 5000 bps → "0.5x deposit", 10000 bps → "1.0x deposit".
export function formatDepositMultiplier(bps: number): string {
  if (bps === 0) return "No deposit";
  const x = bps / 10000;
  return `${x.toFixed(1)}x deposit`;
}

/// Map an overall score (0–100) to a label + tone for display.
/// Never colour-only — the label is always present.
export function trustLabel(score: number): { label: string; tone: "positive" | "warning" | "negative" | "neutral" } {
  if (score >= 80) return { label: "Trusted", tone: "positive" };
  if (score >= 60) return { label: "Established", tone: "positive" };
  if (score >= 40) return { label: "Developing", tone: "warning" };
  return { label: "New or at-risk", tone: "negative" };
}
