"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { foodbarnAbi, CONTRACTS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";

/// Client hooks for the OpenShop wallet (BuyChat 3.0 plan P1 §5).
///
/// Two data sources, deliberately split:
///   - The on-chain FoodBarnVault balance (`useOnChainBalance`) is the source of truth
///     for what the user actually holds. Nothing is ever labelled "available" from a
///     projection alone.
///   - The indexer (`useWalletBalance`) provides the transaction history feed and the
///     wallet-bar figure, and degrades gracefully when it isn't running.
///
/// Withdrawal is an on-chain transaction (FoodBarnVault.refund), never an off-chain
/// ledger entry. The UI follows the transaction lifecycle: request → pending →
/// confirmed/failed.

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

// ---------------------------------------------------------------- on-chain wallet (P1 §5)

export type OnChainBalance = {
  available: bigint; // spendable cash-equivalent (kobo)
  foodPool: bigint; // committed to food dispatch (kobo)
  foodOnly: bigint; // non-withdrawable food-only credit (kobo)
  pendingFee: bigint; // fee held pending dispatch (kobo)
};

/// Read the user's on-chain FoodBarnVault balance — the source of truth for what they
/// actually hold. Returns null when no wallet is connected or the read fails.
export function useOnChainBalance() {
  const { account, isConnected, publicClient } = useChain();
  const [balance, setBalance] = useState<OnChainBalance | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!isConnected || !account || !publicClient) {
      setBalance(null);
      return;
    }
    try {
      const [available, foodPool, foodOnly, pendingFee] = (await publicClient.readContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "balanceOf",
        args: [account],
      })) as [bigint, bigint, bigint, bigint];
      setBalance({ available, foodPool, foodOnly, pendingFee });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "balance read failed");
    }
  }, [account, isConnected, publicClient]);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  return { balance, error, reload: load };
}

/// Withdrawal lifecycle state (request → pending → confirmed/failed).
export type WithdrawState =
  | { phase: "idle" }
  | { phase: "pending"; hash: string }
  | { phase: "confirmed"; hash: string; amountKobo: string }
  | { phase: "failed"; hash: string | null; message: string };

/// On-chain withdrawal via FoodBarnVault.refund(). Returns the lifecycle state so the
/// UI can show request → pending → confirmed/failed. The chain is the source of truth:
/// the balance only changes when the Refunded event lands.
///
/// `refund()` returns ALL cash-equivalent balance (available + foodPool + pendingFee);
/// foodOnly is never returned as cash. The withdrawable figure must match that, or the
/// UI would under-report what actually leaves the wallet.
export function useWithdraw() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const { balance, reload } = useOnChainBalance();
  const [state, setState] = useState<WithdrawState>({ phase: "idle" });

  /// What refund() would actually return: every cash-equivalent bucket, never foodOnly.
  const withdrawableKobo = balance
    ? balance.available + balance.foodPool + balance.pendingFee
    : 0n;

  const withdraw = useCallback(async () => {
    if (!ready) {
      setState({ phase: "failed", hash: null, message: "Connect a wallet first." });
      return;
    }
    if (!balance || withdrawableKobo === 0n) {
      setState({ phase: "failed", hash: null, message: "Nothing to withdraw." });
      return;
    }
    const amount = withdrawableKobo;
    setState({ phase: "pending", hash: "" });
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "refund",
        account: account!,
        args: [],
      });
      setState({ phase: "pending", hash });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      if (receipt.status === "success") {
        setState({ phase: "confirmed", hash, amountKobo: amount.toString() });
      } else {
        setState({ phase: "failed", hash, message: "Transaction reverted on-chain." });
      }
      await reload();
    } catch (e) {
      setState({
        phase: "failed",
        hash: (e as { hash?: string }).hash ?? null,
        message: e instanceof Error ? e.message : "withdrawal failed",
      });
    }
  }, [ready, balance, withdrawableKobo, walletClient, publicClient, account, reload]);

  const reset = useCallback(() => setState({ phase: "idle" }), []);

  return { state, withdraw, reset, balance, withdrawableKobo, isConnected };
}
