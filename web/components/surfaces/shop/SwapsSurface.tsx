"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { decodeEventLog, type Address, type Hex } from "viem";
import { swapAbi, CONTRACTS, ZERO_ADDRESS, isDeployed } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { formatNaira } from "@/lib/money-format";
import { hashText } from "@/lib/hash";
import { parseAddress, errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

function statusMeta(s: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (s) {
    case 1: return { label: "Created", icon: "clock", tone: "warning" };
    case 2: return { label: "Fees locked", icon: "lock", tone: "positive" };
    case 3: return { label: "Initiator sent", icon: "clock", tone: "warning" };
    case 4: return { label: "Counterparty confirmed", icon: "verified", tone: "positive" };
    case 5: return { label: "Counterparty sent", icon: "clock", tone: "warning" };
    case 6: return { label: "Completed", icon: "verified", tone: "positive" };
    case 7: return { label: "Cancelled", icon: "clock", tone: "neutral" };
    case 8: return { label: "Disputed", icon: "warning", tone: "negative" };
    case 9: return { label: "Resolved", icon: "verified", tone: "positive" };
    default: return { label: "None", icon: "clock", tone: "neutral" };
  }
}

type SwapView = {
  initiator: Address; counterparty: Address;
  protectionFee: bigint; initiatorAccepted: boolean; counterpartyAccepted: boolean;
  totalFees: bigint; feesKept: bigint; initiatorRefund: bigint; counterpartyRefund: bigint;
  status: number;
};

/// Swaps (UI §5.8): two-way barter. No item price is shown; each party pays an equal
/// protection fee. Cancel only before the first send; after send, [Open a dispute].
export default function SwapsSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [counterparty, setCounterparty] = useState("");
  const [itemA, setItemA] = useState("Ankara gown");
  const [wantsA, setWantsA] = useState("Leather bag");
  const [itemB, setItemB] = useState("Leather bag");
  const [wantsB, setWantsB] = useState("Ankara gown");

  const [swapId, setSwapId] = useState<Hex | null>(null);
  const [swap, setSwap] = useState<SwapView | null>(null);
  const [proof, setProof] = useState("");

  const parsedCounterparty = useMemo(() => parseAddress(counterparty), [counterparty]);

  const formError = !isConnected
    ? "Sign in to propose a swap."
    : !parsedCounterparty
      ? "Enter a valid counterparty address."
      : account && parsedCounterparty.toLowerCase() === account.toLowerCase()
        ? "Counterparty cannot be your own address."
        : !itemA.trim() || !wantsA.trim() || !itemB.trim() || !wantsB.trim()
          ? "Describe both sides: what each person has and what they want."
          : null;

  function need(): boolean {
    if (!ready) {
      setError("Sign in first.");
      toast.error("Sign in first.");
      return false;
    }
    return true;
  }
  function fail(msg: string) { setError(msg); toast.error(msg); }

  async function createSwap() {
    if (!need() || !account) return;
    if (formError || !parsedCounterparty) { fail(formError ?? "Check the swap terms."); return; }
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.swap,
        abi: swapAbi,
        functionName: "createSwap",
        account: account as Address,
        args: [account as Address, parsedCounterparty, hashText(itemA), hashText(wantsA), hashText(itemB), hashText(wantsB)],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: swapAbi, data: log.data, topics: log.topics });
          if (d.eventName === "SwapCreated") {
            created = (d.args as unknown as { swapId: Hex }).swapId;
            break;
          }
        } catch { /* not this log */ }
      }
      if (created) {
        setSwapId(created);
        await loadSwap(created);
        toast.success("Swap proposed on-chain");
      }
    } catch (e: any) { fail(errorText(e, "createSwap failed")); } finally { setBusy(false); }
  }

  async function loadSwap(id: Hex) {
    if (!publicClient) return;
    try {
      const s = await publicClient.readContract({ address: CONTRACTS.swap, abi: swapAbi, functionName: "getSwap", args: [id] }) as unknown as SwapView;
      setSwap(s);
    } catch (e: any) { fail(errorText(e, "read failed")); }
  }

  async function act(fn: string, args: unknown[], label: string) {
    if (!need() || !swapId) return;
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.swap, abi: swapAbi, functionName: fn, account: account as Address, args: [swapId, ...args] as never[] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadSwap(swapId);
      toast.success(`${label} confirmed on-chain`);
    } catch (e: any) { fail(errorText(e, `${fn} failed`)); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.swap);
  const meta = swap ? statusMeta(swap.status) : null;
  const isInitiator = Boolean(account && swap && account.toLowerCase() === swap.initiator.toLowerCase());
  const isCounterparty = Boolean(account && swap && account.toLowerCase() === swap.counterparty.toLowerCase());

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-negative/30 bg-negative/5 px-3.5 py-2.5 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-warning">
          SwapVault isn&rsquo;t deployed on this network. Set NEXT_PUBLIC_SWAP to turn this on.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="Propose a swap" subtitle="Trade item for item. Both sides pay the same protection fee." />
        <p className="mt-1 text-sm leading-relaxed text-ink-2">
          I have [A] for [B]. Each side pays the same protection fee. It protects the deal, it isn&rsquo;t a payment.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Counterparty address">
            <Input aria-label="Counterparty address" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder="0x…" spellCheck={false} />
          </Field>
          <Field label="I have (hashed on-chain)">
            <Input value={itemA} onChange={(e) => setItemA(e.target.value)} />
          </Field>
          <Field label="I want (hashed on-chain)">
            <Input value={wantsA} onChange={(e) => setWantsA(e.target.value)} />
          </Field>
          <Field label="They have (hashed on-chain)">
            <Input value={itemB} onChange={(e) => setItemB(e.target.value)} />
          </Field>
        </div>
        {formError && (isConnected || counterparty) && <p className="mt-3 text-xs text-ink-2">{formError}</p>}
        <Button onClick={createSwap} disabled={busy || !isConnected || !deployed} className="mt-4">
          {busy ? "Signing…" : "Propose swap"}
        </Button>
      </Card>

      {swapId && swap && meta && (
        <Card className="p-5">
          <CardHeader title="Swap" action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>} />
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{swapId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Protection fee</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(swap.protectionFee)}</dd></div>
            <div><dt className="text-xs text-ink-2">Total fees</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(swap.totalFees)}</dd></div>
            <div><dt className="text-xs text-ink-2">Fees kept</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(swap.feesKept)}</dd></div>
            <div><dt className="text-xs text-ink-2">Init. refund</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(swap.initiatorRefund)}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-positive">
            You are {isInitiator ? "the initiator" : isCounterparty ? "the counterparty" : "an observer"} on this swap.
          </p>

          <div className="mt-4 flex flex-wrap items-end gap-2">
            {swap.status === 1 && (
              <Button size="sm" variant="positive" onClick={() => act("accept", [], "Acceptance")} disabled={busy || !isCounterparty} title={!isCounterparty ? "Counterparty only" : undefined}>Accept</Button>
            )}
            {(swap.status === 2 || swap.status === 4) && (
              <>
                <Field label="Proof"><Input value={proof} onChange={(e) => setProof(e.target.value)} placeholder="handover photo" /></Field>
                <Button size="sm" onClick={() => act("send", [hashText(proof)], "Send")} disabled={busy || !proof.trim()} title={!proof.trim() ? "Attach proof first" : undefined}>Send + proof</Button>
              </>
            )}
            {(swap.status === 3 || swap.status === 5) && (
              <Button size="sm" variant="positive" onClick={() => act("confirm", [], "Receipt confirmation")} disabled={busy} title="Either party can confirm receipt after the other side sent">Confirm receipt</Button>
            )}
            {swap.status < 3 && (
              <Button size="sm" variant="danger" onClick={() => act("cancel", [], "Cancellation")} disabled={busy || (!isInitiator && !isCounterparty)} title={!isInitiator && !isCounterparty ? "Parties only" : undefined}>Cancel</Button>
            )}
            {swap.status >= 3 && swap.status < 6 && (
              <Button size="sm" variant="danger" onClick={() => act("raiseDispute", [], "Dispute")} disabled={busy || (!isInitiator && !isCounterparty)} title={!isInitiator && !isCounterparty ? "Parties only" : undefined}>Dispute</Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
