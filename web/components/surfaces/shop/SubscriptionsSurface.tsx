"use client";

import { useState } from "react";
import { decodeEventLog, type Address, type Hex } from "viem";
import { subscriptionAbi, CONTRACTS, ZERO_ADDRESS, isDeployed } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { nairaToKobo, formatNaira } from "@/lib/money-format";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

const STATUS = ["NONE", "FUNDED", "CANCELLED", "DISPUTED", "RELEASED"] as const;

function statusMeta(s: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (s) {
    case 1: return { label: "Funded", icon: "lock", tone: "positive" };
    case 2: return { label: "Cancelled", icon: "clock", tone: "neutral" };
    case 3: return { label: "Disputed", icon: "warning", tone: "negative" };
    case 4: return { label: "Released", icon: "verified", tone: "positive" };
    default: return { label: "None", icon: "clock", tone: "neutral" };
  }
}

type SubView = {
  buyer: Address; seller: Address;
  amountPerCycle: bigint; cycleCount: bigint; protocolFee: bigint;
  fundedAmount: bigint; autoReleaseWindow: bigint; releasedCycles: bigint;
  refunded: bigint; disputedCycle: bigint; feeRefunded: boolean; status: number;
};

/// Subscriptions / retainers (UI §5.9 vertical, build plan §4.11): N-cycle upfront
/// funding, per-cycle fulfil → release, single-cycle dispute isolation, cancel/refund.
export default function SubscriptionsSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [seller, setSeller] = useState<Address>(ZERO_ADDRESS);
  const [perCycle, setPerCycle] = useState("5000");
  const [cycles, setCycles] = useState("4");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  const [subId, setSubId] = useState<Hex | null>(null);
  const [sub, setSub] = useState<SubView | null>(null);
  const [cycleInput, setCycleInput] = useState("0");

  function fail(msg: string) { setError(msg); }
  function need() { if (!ready) { fail("Connect a wallet first."); return false; } return true; }

  async function createSubscription() {
    if (!need()) return;
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.subscription,
        abi: subscriptionAbi,
        functionName: "createSubscription",
        account: account!,
        args: [account!, seller, nairaToKobo(perCycle), BigInt(cycles), BigInt(feeBps), BigInt(Number(windowDays) * 86400)],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: subscriptionAbi, data: log.data, topics: log.topics });
          if (d.eventName === "SubscriptionCreated") {
            const id = (d.args as unknown as { subId: Hex }).subId;
            setSubId(id);
            await loadSub(id);
            break;
          }
        } catch { /* not this log */ }
      }
    } catch (e: any) { fail(e?.message ?? "createSubscription failed"); } finally { setBusy(false); }
  }

  async function loadSub(id: Hex) {
    if (!publicClient) return;
    try {
      const s = await publicClient.readContract({ address: CONTRACTS.subscription, abi: subscriptionAbi, functionName: "getSubscription", args: [id] }) as unknown as SubView;
      setSub(s);
    } catch (e: any) { fail(e?.message ?? "read failed"); }
  }

  async function act(fn: string, args: unknown[]) {
    if (!need() || !subId) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.subscription, abi: subscriptionAbi, functionName: fn, account: account!, args: [subId, ...args] });
      await loadSub(subId);
    } catch (e: any) { fail(e?.message ?? `${fn} failed`); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.subscription);
  const meta = sub ? statusMeta(sub.status) : null;

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          SubscriptionVault is not deployed — set NEXT_PUBLIC_SUBSCRIPTION to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="New subscription" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Seller address">
            <Input value={seller} onChange={(e) => setSeller(e.target.value as Address)} />
          </Field>
          <Field label="Amount per cycle (NGN)">
            <Input value={perCycle} onChange={(e) => setPerCycle(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Cycles">
            <Input value={cycles} onChange={(e) => setCycles(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Fee (bps)">
            <Input value={feeBps} onChange={(e) => setFeeBps(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Auto-release window (days)">
            <Input value={windowDays} onChange={(e) => setWindowDays(e.target.value)} inputMode="numeric" />
          </Field>
        </div>
        <Button onClick={createSubscription} disabled={busy || !isConnected || !deployed} className="mt-4">
          {busy ? "Signing…" : "Create subscription"}
        </Button>
      </Card>

      {subId && sub && meta && (
        <Card className="p-5">
          <CardHeader title="Subscription" action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>} />
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{subId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Per cycle</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(sub.amountPerCycle)}</dd></div>
            <div><dt className="text-xs text-ink-2">Cycles</dt><dd className="mt-1 font-mono text-sm tabular-nums">{sub.releasedCycles.toString()} / {sub.cycleCount.toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Funded</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(sub.fundedAmount)}</dd></div>
            <div><dt className="text-xs text-ink-2">Refunded</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(sub.refunded)}</dd></div>
          </dl>

          {sub.status === 1 && (
            <div className="mt-4 flex flex-wrap items-end gap-2">
              <Field label="Cycle #">
                <Input value={cycleInput} onChange={(e) => setCycleInput(e.target.value)} inputMode="numeric" />
              </Field>
              <Button size="sm" onClick={() => act("fulfillCycle", [BigInt(cycleInput)])} disabled={busy}>Fulfil</Button>
              <Button size="sm" variant="positive" onClick={() => act("releaseCycle", [BigInt(cycleInput)])} disabled={busy}>Release</Button>
              <Button size="sm" variant="secondary" onClick={() => act("autoReleaseCycle", [BigInt(cycleInput)])} disabled={busy}>Auto-release</Button>
              <Button size="sm" variant="danger" onClick={() => act("raiseCycleDispute", [BigInt(cycleInput)])} disabled={busy}>Dispute</Button>
              <Button size="sm" variant="danger" onClick={() => act("cancel", [])} disabled={busy}>Cancel</Button>
              <Button size="sm" variant="secondary" onClick={() => act("sellerCancel", [])} disabled={busy}>Seller cancel</Button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
