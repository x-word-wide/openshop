"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";

/// Client hooks for the OpenShop indexer (services/indexer). These poll the read-only
/// HTTP API and degrade gracefully when it isn't running — the UI falls back to its
/// placeholders, so the app still builds and renders without the service up.

export type WalletBalance = {
  available: string; // spendable-cash NGN kobo (the wallet-bar figure)
  foodPool: string;
  foodOnly: string;
  pendingFee: string;
  refunded: string;
  lockedKobo: string; // escrow funds committed as buyer (funded, not yet released)
};

export type ActivityItem = {
  id: string;
  surface: string;
  event: string;
  label: string;
  addresses: string[]; // involved parties (lowercased); [] when unattributed
  amountKobo: string | null;
  block: string;
  tx: string;
};

const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL ?? "";
const POLL_MS = 15_000;

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${INDEXER_URL}${path}`);
  if (!res.ok) throw new Error(`indexer ${res.status}`);
  return res.json() as Promise<T>;
}

/// Per-address NGN balance + personal activity. Returns nulls when the indexer is absent.
export function useWalletBalance() {
  const { address, isConnected } = useAccount();
  const [balance, setBalance] = useState<WalletBalance | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);

  useEffect(() => {
    if (!isConnected || !address || !INDEXER_URL) {
      setBalance(null);
      setActivity([]);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const data = await getJson<{ balance: WalletBalance; activity: ActivityItem[] }>(
          `/api/v1/wallet/${address}`,
        );
        if (!cancelled) {
          setBalance(data.balance);
          setActivity(data.activity ?? []);
        }
      } catch {
        /* indexer down — keep last known value */
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [address, isConnected]);

  return { balance, activity, live: Boolean(INDEXER_URL && balance) };
}

/// Global activity feed (agent rail). Empty when the indexer is absent.
export function useAgentActivity(limit = 20) {
  const [activity, setActivity] = useState<ActivityItem[]>([]);

  useEffect(() => {
    if (!INDEXER_URL) {
      setActivity([]);
      return;
    }
    let cancelled = false;
    const tick = async () => {
      try {
        const data = await getJson<{ activity: ActivityItem[] }>(
          `/api/v1/activity?limit=${limit}`,
        );
        if (!cancelled) setActivity(data.activity ?? []);
      } catch {
        /* indexer down */
      }
    };
    tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [limit]);

  return { activity, live: Boolean(INDEXER_URL && activity.length) };
}
