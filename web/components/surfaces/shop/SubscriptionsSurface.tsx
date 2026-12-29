"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { decodeEventLog, type Address, type Hex } from "viem";
import { subscriptionAbi, CONTRACTS, isDeployed } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { formatNaira } from "@/lib/money-format";
import { parseAddress, parseNairaKobo, parseWholeNumber, errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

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

  const [seller, setSeller] = useState("");
  const [perCycle, setPerCycle] = useState("");
  const [cycles, setCycles] = useState("4");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  const [subId, setSubId] = useState<Hex | null>(null);
  const [sub, setSub] = useState<SubView | null>(null);
  const [cycleInput, setCycleInput] = useState("0");

  const parsed = useMemo(() => ({
    sellerAddr: parseAddress(seller),
    perCycleKobo: parseNairaKobo(perCycle),
    cyclesN: parseWholeNumber(cycles, { min: 1, max: 120 }),
    fee: parseWholeNumber(feeBps, { min: 0, max: 9999 }),
    windowD: parseWholeNumber(windowDays, { min: 1, max: 365 }),
  }), [seller, perCycle, cycles, feeBps, windowDays]);

  const formError = !isConnected
    ? "Connect a wallet to create a subscription."
    : !parsed.sellerAddr
      ? "Enter a valid seller address."
      : account && parsed.sellerAddr.toLowerCase() === account.toLowerCase()
        ? "Seller cannot be your own address."
        : !parsed.perCycleKobo
          ? "Enter the amount per cycle in NGN."
          : parsed.cyclesN === null
            ? "Cycles must be a whole number 1–120."
            : parsed.fee === null
              ? "Fee must be 0–9999 bps."
              : parsed.windowD === null
                ? "Auto-release window must be 1–365 days."
                : null;

  const parsedCycle = useMemo(() => {
    if (!sub) return null;
    const n = parseWholeNumber(cycleInput, { min: 0 });
    if (n === null || n >= sub.cycleCount) return null;
    return n;
  }, [cycleInput, sub]);

  function need(): boolean {
    if (!ready) {
      setError("Connect a wallet first.");
      toast.error("Connect a wallet first.");
      return false;
    }
    return true;
  }
  function fail(msg: string) { setError(msg); toast.error(msg); }

  async function createSubscription() {
    if (!need() || !account) return;
    if (formError || !parsed.sellerAddr || !parsed.perCycleKobo || parsed.cyclesN === null || parsed.fee === null || parsed.windowD === null) {
      fail(formError ?? "Check the subscription terms.");
      return;
    }
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.subscription,
        abi: subscriptionAbi,
        functionName: "createSubscription",
        account: account as Address,
        args: [account as Address, parsed.sellerAddr, parsed.perCycleKobo, parsed.cyclesN, parsed.fee, parsed.windowD * 86400n],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: subscriptionAbi, data: log.data, topics: log.topics });
          if (d.eventName === "SubscriptionCreated") {
            created = (d.args as unknown as { subId: Hex }).subId;
            break;
          }
        } catch { /* not this log */ }
      }
      if (created) {
        setSubId(created);
        await loadSub(created);
        toast.success("Subscription created on-chain");
      }
    } catch (e: any) { fail(errorText(e, "createSubscription failed")); } finally { setBusy(false); }
  }

  async function loadSub(id: Hex) {
    if (!publicClient) return;
    try {
      const s = await publicClient.readContract({ address: CONTRACTS.subscription, abi: subscriptionAbi, functionName: "getSubscription", args: [id] }) as unknown as SubView;
      setSub(s);
    } catch (e: any) { fail(errorText(e, "read failed")); }
  }

  async function act(fn: string, args: unknown[], label: string) {
    if (!need() || !subId) return;
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.subscription, abi: subscriptionAbi, functionName: fn, account: account as Address, args: [subId, ...args] as never[] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadSub(subId);
      toast.success(`${label} confirmed on-chain`);
    } catch (e: any) { fail(errorText(e, `${fn} failed`)); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.subscription);
  const meta = sub ? statusMeta(sub.status) : null;
  const isBuyer = Boolean(account && sub && account.toLowerCase() === sub.buyer.toLowerCase());
  const isSeller = Boolean(account && sub && account.toLowerCase() === sub.seller.toLowerCase());

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-negative/30 bg-negative/5 px-3.5 py-2.5 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-warning">
          SubscriptionVault is not deployed — set NEXT_PUBLIC_SUBSCRIPTION to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="New subscription" subtitle="N-cycle upfront funding · per-cycle fulfil → release · single-cycle dispute isolation" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Seller address">
            <Input aria-label="Seller address" value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="0x…" spellCheck={false} />
          </Field>
          <Field label="Amount per cycle (NGN)">
            <Input aria-label="Amount per cycle (NGN)" value={perCycle} onChange={(e) => setPerCycle(e.target.value)} inputMode="decimal" placeholder="5000" />
          </Field>
          <Field label="Cycles">
            <Input value={cycles} onChange={(e) => setCycles(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Fee (bps)" hint="100 = 1%">
            <Input value={feeBps} onChange={(e) => setFeeBps(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Auto-release window (days)">
            <Input value={windowDays} onChange={(e) => setWindowDays(e.target.value)} inputMode="numeric" />
          </Field>
        </div>
        {formError && (isConnected || seller || perCycle) && <p className="mt-3 text-xs text-ink-2">{formError}</p>}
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
          <p className="mt-3 text-xs text-positive">
            You are {isBuyer ? "the buyer" : isSeller ? "the seller" : "an observer"} on this subscription.
          </p>

          {sub.status === 1 && (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Cycle #" error={cycleInput.trim() !== "" && parsedCycle === null ? `Enter 0–${Number(sub.cycleCount) - 1}` : null}>
                  <Input value={cycleInput} onChange={(e) => setCycleInput(e.target.value)} inputMode="numeric" className="w-28" />
                </Field>
                <Button size="sm" onClick={() => parsedCycle !== null && act("fulfillCycle", [parsedCycle], "Fulfilment")} disabled={busy || parsedCycle === null || !isSeller} title={!isSeller ? "Seller fulfils a cycle" : undefined}>Fulfil</Button>
                <Button size="sm" variant="positive" onClick={() => parsedCycle !== null && act("releaseCycle", [parsedCycle], "Release")} disabled={busy || parsedCycle === null || !isBuyer} title={!isBuyer ? "Buyer releases a fulfilled cycle" : undefined}>Release</Button>
                <Button size="sm" variant="secondary" onClick={() => parsedCycle !== null && act("autoReleaseCycle", [parsedCycle], "Auto-release")} disabled={busy || parsedCycle === null} title="Anyone may trigger after the window">Auto-release</Button>
                <Button size="sm" variant="danger" onClick={() => parsedCycle !== null && act("raiseCycleDispute", [parsedCycle], "Cycle dispute")} disabled={busy || parsedCycle === null || (!isBuyer && !isSeller)}>Dispute</Button>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                <Button size="sm" variant="danger" onClick={() => act("cancel", [], "Cancellation")} disabled={busy || !isBuyer} title={!isBuyer ? "Buyer cancels" : undefined}>Cancel subscription</Button>
                <Button size="sm" variant="secondary" onClick={() => act("sellerCancel", [], "Seller cancellation")} disabled={busy || !isSeller} title={!isSeller ? "Seller cancels" : undefined}>Seller cancel</Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
