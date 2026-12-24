"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";

/// Client hooks for the vendor dashboard (BuyChat 3.0 plan P2 §6).
///
/// Vendor data comes from the indexer's read API (/api/v1/vendor/:address), which is
/// derived from on-chain escrow events. It degrades gracefully when the indexer isn't
/// running — the UI falls back to an empty state, so the app still builds and renders
/// without the service up.
///
/// Money is integer kobo as decimal strings throughout. Revenue is what the chain has
/// actually released to the seller — never an optimistic figure.

export type VendorDeal = {
  agreementId: string;
  status:
    | "none"
    | "funded"
    | "disputed"
    | "resolved-buyer"
    | "resolved-seller"
    | "refund-due"
    | "refunded"
    | "cancelled";
  fundedAmountKobo: string;
  releasedKobo: string;
  buyer: string | null;
};

export type VendorSummary = {
  address: string;
  deals: VendorDeal[];
  revenueKobo: string; // released to the seller (on-chain, source of truth)
  fundedKobo: string; // committed by buyers
  orders: number;
  byStatus: Record<string, number>;
};

const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL ?? "";
const POLL_MS = 15_000;

/// Fetch the vendor summary for an address. Returns null when the service isn't
/// configured or the request fails — callers must treat null as "no vendor data" and
/// render an empty state.
export function useVendor(address: string | undefined) {
  const [summary, setSummary] = useState<VendorSummary | null>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    if (!address || !INDEXER_URL) {
      setSummary(null);
      setLive(false);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const res = await fetch(`${INDEXER_URL}/api/v1/vendor/${address}`);
        if (!res.ok) throw new Error(`indexer ${res.status}`);
        const data = (await res.json()) as VendorSummary;
        if (!cancelled) {
          setSummary(data);
          setLive(true);
        }
      } catch {
        if (!cancelled) setLive(false);
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [address]);

  return { summary, live };
}

/// Connected-wallet guard for vendor pages: returns the address only when connected.
export function useVendorAddress() {
  const { address, isConnected } = useAccount();
  return isConnected && address ? address : undefined;
}