"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { decodeEventLog, type Address, type Hex } from "viem";
import { foodbarnAbi, circleAbi, slotTradeAbi, bidCircleAbi, CONTRACTS, ZERO_ADDRESS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { parseNairaKobo, parseWholeNumber, errorText } from "@/lib/validate";
import { randomBytes32, discountCommitment } from "@/lib/hash";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { MoneyValue } from "@/components/ui/MoneyValue";
import { MarketCardBox } from "@/components/ui/MarketCardBox";
import { ApprovalModal } from "@/components/ui/ApprovalModal";

const SLOT_STATUS = ["OPEN", "BID", "ACCEPTED", "DECLINED", "FROZEN"] as const;

function errText(e: unknown, fallback: string) {
  return errorText(e, fallback);
}

/// FoodBarn surface (UI §7): wallet balance, group pot, Ajo circle, and slot trading.
/// The market-card grid is a designed preview — card state comes from the FoodBarnVault
/// once the on-chain card registry is indexed.
export default function FoodBarnSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState<string | null>(null);
  const [approvalOpen, setApprovalOpen] = useState(false);

  // balance
  const [fb, setFb] = useState<{ available: bigint; foodPool: bigint; foodOnly: bigint; pendingFee: bigint } | null>(null);
  const [fbMark, setFbMark] = useState("5000");

  // pot
  const [pot, setPot] = useState<{ unitTarget: bigint; currentPot: bigint; unlockedUnits: bigint } | null>(null);
  const [potAmount, setPotAmount] = useState("5000");

  // circle
  const [circle, setCircle] = useState<{ cycle: bigint; collected: bigint; capacity: bigint; contribution: bigint; totalPaidOut: bigint; hasTaken: boolean } | null>(null);

  // slot
  const [slotBalance, setSlotBalance] = useState<bigint | null>(null);
  const [slotId, setSlotId] = useState("");
  const [slotAsk, setSlotAsk] = useState("");
  const [slot, setSlot] = useState<{ seller: Address; askPrice: bigint; bidder: Address; bid: bigint; bidFee: bigint; status: number } | null>(null);

  // bid circle (sealed-bid Ajo)
  const [bidCircle, setBidCircle] = useState<{ cycle: bigint; collected: bigint; capacity: bigint; contribution: bigint; totalPaidOut: bigint; patiencePool: bigint; isMember: boolean; hasTaken: boolean } | null>(null);
  const [bidDiscount, setBidDiscount] = useState("0");
  const [bidSalt, setBidSalt] = useState<Hex | null>(null);

  const markKobo = useMemo(() => parseNairaKobo(fbMark), [fbMark]);
  const potKobo = useMemo(() => parseNairaKobo(potAmount), [potAmount]);
  const slotAskKobo = useMemo(() => parseNairaKobo(slotAsk), [slotAsk]);
  const parsedSlotId = useMemo(() => parseWholeNumber(slotId, { min: 0 }), [slotId]);
  const bidDiscountKobo = useMemo(
    () => (bidDiscount.trim() === "0" ? 0n : parseNairaKobo(bidDiscount)),
    [bidDiscount],
  );

  function fail(msg: string) {
    setError(msg);
    toast.error(msg);
  }

  async function withWrite(label: string, fn: () => Promise<void>) {
    if (!ready) {
      fail("Connect a wallet first.");
      throw new Error("Connect a wallet first.");
    }
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      const msg = errText(e, `${label} failed`);
      setError(msg);
      toast.error(`${label} failed`, { description: msg });
      throw e;
    } finally {
      setBusy(false);
    }
  }

  function requireWalletForLoad(what: string): boolean {
    if (!isConnected || !account) {
      toast.error("Connect a wallet to load your " + what + ".");
      return false;
    }
    if (!publicClient) {
      toast.error("No RPC connection — check NEXT_PUBLIC_RPC_URL.");
      return false;
    }
    return true;
  }

  async function loadFoodBarn() {
    if (!requireWalletForLoad("FoodBarn balance")) return;
    setLoading("fb");
    try {
      const bal = (await publicClient!.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "balanceOf", args: [account!] })) as [bigint, bigint, bigint, bigint];
      setFb({ available: bal[0], foodPool: bal[1], foodOnly: bal[2], pendingFee: bal[3] });
      setError(null);
    } catch (e: any) {
      fail(errText(e, "foodbarn read failed"));
    } finally {
      setLoading(null);
    }
  }

  async function markBoxes() {
    if (!markKobo) {
      const msg = "Enter a valid mark-boxes amount in NGN.";
      fail(msg);
      throw new Error(msg);
    }
    await withWrite("Mark boxes", async () => {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "markBoxes", account: account as Address, args: [markKobo] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadFoodBarn();
      toast.success("Boxes marked on-chain");
    });
  }

  async function refundFoodBarn() {
    if (!isConnected || !account) return fail("Connect a wallet first.");
    if (!fb) return fail("Load your FoodBarn balance first so you know what refundable cash exists.");
    if (fb.available + fb.foodPool + fb.pendingFee === 0n) {
      return fail("Nothing to refund — only cash-equivalent buckets are returned (food-only credit stays food-only).");
    }
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "refund", account: account as Address, args: [] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadFoodBarn();
      toast.success("Refund confirmed on-chain");
    } catch (e: any) { fail(errText(e, "refund failed")); } finally { setBusy(false); }
  }

  async function loadPot() {
    if (!publicClient) return fail("No RPC connection.");
    setLoading("pot");
    try {
      const [unitTarget, currentPot, unlockedUnits] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unitTarget" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "currentPot" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unlockedUnits" }),
      ]);
      setPot({ unitTarget: unitTarget as bigint, currentPot: currentPot as bigint, unlockedUnits: unlockedUnits as bigint });
      setError(null);
    } catch (e: any) { fail(errText(e, "pot read failed")); } finally { setLoading(null); }
  }

  async function contributeToPot() {
    if (!potKobo) return fail("Enter a valid contribution in NGN.");
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "contributeToPot", account: account as Address, args: [potKobo] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadPot();
      toast.success("Contribution confirmed on-chain");
    } catch (e: any) { fail(errText(e, "contribute failed")); } finally { setBusy(false); }
  }

  async function loadCircle() {
    if (!requireWalletForLoad("circle stats")) return;
    setLoading("circle");
    try {
      const [cycle, collected, capacity, contribution, totalPaidOut, hasTaken] = await Promise.all([
        publicClient!.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "cycle" }),
        publicClient!.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "collected" }),
        publicClient!.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "capacity" }),
        publicClient!.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "contribution" }),
        publicClient!.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "totalPaidOut" }),
        publicClient!.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "hasTaken", args: [account!] }),
      ]);
      setCircle({ cycle: cycle as bigint, collected: collected as bigint, capacity: capacity as bigint, contribution: contribution as bigint, totalPaidOut: totalPaidOut as bigint, hasTaken: hasTaken as boolean });
      setError(null);
    } catch (e: any) { fail(errText(e, "circle read failed")); } finally { setLoading(null); }
  }

  async function joinCircle() {
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "join", account: account as Address, args: [] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadCircle();
      toast.success("Joined circle on-chain");
    } catch (e: any) { fail(errText(e, "join failed")); } finally { setBusy(false); }
  }

  async function settleCircle() {
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "settle", account: account as Address, args: [] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadCircle();
      toast.success("Circle settle confirmed");
    } catch (e: any) { fail(errText(e, "settle failed")); } finally { setBusy(false); }
  }

  async function loadSlotBalance() {
    if (!requireWalletForLoad("slot balance")) return;
    setLoading("slotBal");
    try {
      const b = await publicClient!.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "balances", args: [account!] });
      setSlotBalance(b as bigint);
      setError(null);
    } catch (e: any) { fail(errText(e, "slot balance read failed")); } finally { setLoading(null); }
  }

  async function loadSlot() {
    if (!publicClient) return fail("No RPC connection.");
    if (parsedSlotId === null) return fail("Enter a numeric slot # first.");
    setLoading("slot");
    try {
      const s = (await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "slots", args: [parsedSlotId] })) as [Address, bigint, Address, bigint, bigint, number];
      setSlot({ seller: s[0], askPrice: s[1], bidder: s[2], bid: s[3], bidFee: s[4], status: s[5] });
      setError(null);
    } catch (e: any) { fail(errText(e, "slot read failed")); } finally { setLoading(null); }
  }

  async function listSlot() {
    if (!slotAskKobo) return fail("Enter a valid ask price in NGN.");
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "listSlot", account: account as Address, args: [slotAskKobo] });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let listedId: string | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: slotTradeAbi, data: log.data, topics: log.topics });
          if (d.eventName === "SlotListed") { listedId = String((d.args as any).slotId); break; }
        } catch { /* not this log */ }
      }
      if (listedId) {
        setSlotId(listedId);
        toast.success(`Slot #${listedId} listed on-chain`);
      } else {
        toast.success("Slot listed on-chain");
      }
      await loadSlotBalance();
    } catch (e: any) { fail(errText(e, "list failed")); } finally { setBusy(false); }
  }

  async function slotAction(fn: string, label: string, after?: () => Promise<void>) {
    if (!ready) return fail("Connect a wallet first.");
    if (parsedSlotId === null) return fail("Enter a numeric slot # first.");
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: fn, account: account as Address, args: [parsedSlotId] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadSlot();
      if (after) await after();
      toast.success(`${label} confirmed on-chain`);
    } catch (e: any) { fail(errText(e, `${label.toLowerCase()} failed`)); } finally { setBusy(false); }
  }

  async function loadBidCircle() {
    if (!requireWalletForLoad("bid circle")) return;
    setLoading("bidCircle");
    try {
      const [cycle, collected, capacity, contribution, totalPaidOut, patiencePool, isMember, hasTaken] = await Promise.all([
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "cycle" }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "collected" }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "capacity" }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "contribution" }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "totalPaidOut" }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "patiencePool" }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "isMember", args: [account!] }),
        publicClient!.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "hasTaken", args: [account!] }),
      ]);
      setBidCircle({ cycle: cycle as bigint, collected: collected as bigint, capacity: capacity as bigint, contribution: contribution as bigint, totalPaidOut: totalPaidOut as bigint, patiencePool: patiencePool as bigint, isMember: isMember as boolean, hasTaken: hasTaken as boolean });
      setError(null);
    } catch (e: any) { fail(errText(e, "bid circle read failed")); } finally { setLoading(null); }
  }

  async function joinBidCircle() {
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "join", account: account as Address, args: [] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadBidCircle();
      toast.success("Joined bid circle on-chain");
    } catch (e: any) { fail(errText(e, "join failed")); } finally { setBusy(false); }
  }

  async function commitBidCircle() {
    if (bidDiscountKobo === null) return fail("Enter a valid discount in NGN (0 allowed).");
    setBusy(true); setError(null);
    try {
      const salt = randomBytes32();
      const commitment = discountCommitment(bidDiscountKobo, salt);
      const hash = await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "commitBid", account: account as Address, args: [commitment] });
      await publicClient!.waitForTransactionReceipt({ hash });
      setBidSalt(salt);
      await loadBidCircle();
      toast.success("Bid commitment confirmed on-chain", {
        description: "Keep this tab open — the salt is needed to reveal after the commit window.",
      });
    } catch (e: any) { fail(errText(e, "commit failed")); } finally { setBusy(false); }
  }

  async function revealBidCircle() {
    if (!bidSalt) return fail("Commit a bid first — the reveal salt is only held in this tab.");
    if (bidDiscountKobo === null) return fail("Enter the same discount you committed.");
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "revealBid", account: account as Address, args: [bidDiscountKobo, bidSalt] });
      await publicClient!.waitForTransactionReceipt({ hash });
      setBidSalt(null);
      await loadBidCircle();
      toast.success("Bid revealed on-chain");
    } catch (e: any) { fail(errText(e, "reveal failed")); } finally { setBusy(false); }
  }

  async function settleBidCircle() {
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "settle", account: account as Address, args: [] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadBidCircle();
      toast.success("Bid circle settle confirmed");
    } catch (e: any) { fail(errText(e, "settle failed")); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-5">
      {error && (
        <p role="alert" className="rounded-xl border border-negative/30 bg-negative/5 px-3.5 py-2.5 text-sm text-negative">
          {error}
        </p>
      )}

      <Card className="p-5">
        <CardHeader
          title="Wallet"
          subtitle="FoodBarnVault buckets — food-only credit is never withdrawable as cash"
          action={<Button size="sm" variant="secondary" onClick={loadFoodBarn} disabled={loading === "fb" || busy}>{loading === "fb" ? "Loading…" : "Load"}</Button>}
        />
        {fb ? (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Available</dt><dd className="mt-1"><MoneyValue kobo={fb.available} /></dd></div>
            <div><dt className="text-xs text-ink-2">Food pool</dt><dd className="mt-1"><MoneyValue kobo={fb.foodPool} /></dd></div>
            <div><dt className="text-xs text-ink-2">Food-only</dt><dd className="mt-1"><MoneyValue kobo={fb.foodOnly} /></dd></div>
            <div><dt className="text-xs text-ink-2">Pending fee</dt><dd className="mt-1"><MoneyValue kobo={fb.pendingFee} /></dd></div>
          </dl>
        ) : (
          <p className="mt-3 text-sm text-ink-2">
            {isConnected ? "Load your FoodBarn balance to see each bucket." : "Connect a wallet and load your FoodBarn balance."}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Mark boxes (NGN)" error={fbMark && !markKobo ? "Invalid amount" : null}>
            <Input value={fbMark} onChange={(e) => setFbMark(e.target.value)} inputMode="decimal" />
          </Field>
          <Button onClick={() => setApprovalOpen(true)} disabled={busy || !isConnected || !markKobo}>Mark boxes</Button>
          <Button variant="danger" onClick={refundFoodBarn} disabled={busy || !isConnected}>Refund unused</Button>
        </div>
        <p className="mt-2 text-xs text-ink-2">
          Mark boxes credits meal boxes from your cash-equivalent balance. Refund returns
          available + food pool + pending fee only.
        </p>
      </Card>

      <Card className="p-5">
        <CardHeader
          title="Group pot"
          action={<Button size="sm" variant="secondary" onClick={loadPot} disabled={loading === "pot" || busy}>{loading === "pot" ? "Loading…" : "Load"}</Button>}
        />
        {pot && (
          <dl className="mt-4 grid grid-cols-3 gap-4">
            <div><dt className="text-xs text-ink-2">Unit target</dt><dd className="mt-1"><MoneyValue kobo={pot.unitTarget} /></dd></div>
            <div><dt className="text-xs text-ink-2">Current pot</dt><dd className="mt-1"><MoneyValue kobo={pot.currentPot} /></dd></div>
            <div><dt className="text-xs text-ink-2">Unlocked units</dt><dd className="mt-1 font-mono text-sm tabular-nums">{pot.unlockedUnits.toString()}</dd></div>
          </dl>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Contribute (NGN)" error={potAmount && !potKobo ? "Invalid amount" : null}>
            <Input value={potAmount} onChange={(e) => setPotAmount(e.target.value)} inputMode="decimal" />
          </Field>
          <Button variant="gold" onClick={contributeToPot} disabled={busy || !isConnected || !potKobo}>Contribute</Button>
        </div>
      </Card>

      <Card className="p-5">
        <CardHeader
          title="Circle (Ajo)"
          subtitle="Rotating savings — longest waiter takes the pot"
          action={<Button size="sm" variant="secondary" onClick={loadCircle} disabled={loading === "circle" || busy}>{loading === "circle" ? "Loading…" : "Load"}</Button>}
        />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={joinCircle} disabled={busy || !isConnected}>Join circle</Button>
          <Button variant="positive" onClick={settleCircle} disabled={busy || !isConnected}>Settle (longest waiter)</Button>
        </div>
        {circle && (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Cycle</dt><dd className="mt-1 font-mono text-sm tabular-nums">{circle.cycle.toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Collected / target</dt><dd className="mt-1 font-mono text-sm tabular-nums">{circle.collected.toString()} / {(circle.capacity * circle.contribution).toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Paid out</dt><dd className="mt-1"><MoneyValue kobo={circle.totalPaidOut} /></dd></div>
            <div><dt className="text-xs text-ink-2">You took the pot</dt><dd className="mt-1 font-mono text-sm">{circle.hasTaken ? "yes" : "no"}</dd></div>
          </dl>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader
          title="Slot trading"
          action={<Button size="sm" variant="secondary" onClick={loadSlotBalance} disabled={loading === "slotBal" || busy}>{loading === "slotBal" ? "Loading…" : "Load balance"}</Button>}
        />
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Ask price (NGN)" error={slotAsk && !slotAskKobo ? "Invalid amount" : null}>
            <Input value={slotAsk} onChange={(e) => setSlotAsk(e.target.value)} inputMode="decimal" />
          </Field>
          <Button onClick={listSlot} disabled={busy || !isConnected || !slotAskKobo}>List slot</Button>
          <Field label="Slot #" error={slotId && parsedSlotId === null ? "Numeric id" : null}>
            <Input value={slotId} onChange={(e) => setSlotId(e.target.value)} inputMode="numeric" className="w-28" />
          </Field>
          <Button variant="secondary" onClick={loadSlot} disabled={loading === "slot" || busy || parsedSlotId === null}>
            {loading === "slot" ? "Loading…" : "Load slot"}
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={() => slotAction("bidOnSlot", "Bid", loadSlotBalance)} disabled={busy || !isConnected || parsedSlotId === null}>Bid</Button>
          <Button variant="positive" onClick={() => slotAction("acceptSlot", "Accept", loadSlotBalance)} disabled={busy || !isConnected || parsedSlotId === null}>Accept</Button>
          <Button variant="danger" onClick={() => slotAction("declineSlot", "Decline")} disabled={busy || !isConnected || parsedSlotId === null}>Decline</Button>
          <Button variant="secondary" onClick={() => slotAction("freezeSlot", "Freeze")} disabled={busy || !isConnected || parsedSlotId === null}>Freeze</Button>
        </div>
        {slotBalance !== null && (
          <p className="mt-3 text-sm text-ink-2">
            Your slot balance: <span className="font-mono tabular-nums text-ink"><MoneyValue kobo={slotBalance} /></span>
          </p>
        )}
        {slot && (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div><dt className="text-xs text-ink-2">Seller</dt><dd className="mt-1 break-all font-mono text-xs">{slot.seller}</dd></div>
            <div><dt className="text-xs text-ink-2">Ask</dt><dd className="mt-1"><MoneyValue kobo={slot.askPrice} /></dd></div>
            <div><dt className="text-xs text-ink-2">Bidder</dt><dd className="mt-1 break-all font-mono text-xs">{slot.bidder.toLowerCase() === ZERO_ADDRESS ? "—" : slot.bidder}</dd></div>
            <div><dt className="text-xs text-ink-2">Bid</dt><dd className="mt-1"><MoneyValue kobo={slot.bid} /></dd></div>
            <div><dt className="text-xs text-ink-2">Bid fee</dt><dd className="mt-1"><MoneyValue kobo={slot.bidFee} /></dd></div>
            <div><dt className="text-xs text-ink-2">Status</dt><dd className="mt-1 font-mono text-sm">{SLOT_STATUS[slot.status] ?? slot.status}</dd></div>
          </dl>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader
          title="Bid circle (sealed-bid Ajo)"
          subtitle="Commit a discount, then reveal with the in-tab salt"
          action={<Button size="sm" variant="secondary" onClick={loadBidCircle} disabled={loading === "bidCircle" || busy}>{loading === "bidCircle" ? "Loading…" : "Load"}</Button>}
        />
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Button onClick={joinBidCircle} disabled={busy || !isConnected}>Join</Button>
          <Field label="Discount (NGN)" hint="0 allowed" error={bidDiscount && bidDiscountKobo === null ? "Invalid amount" : null}>
            <Input value={bidDiscount} onChange={(e) => setBidDiscount(e.target.value)} inputMode="decimal" />
          </Field>
          <Button onClick={commitBidCircle} disabled={busy || !isConnected || bidDiscountKobo === null}>Commit bid</Button>
          <Button variant="positive" onClick={revealBidCircle} disabled={busy || !bidSalt || bidDiscountKobo === null} title={!bidSalt ? "Commit first — the salt lives only in this tab" : undefined}>Reveal</Button>
          <Button variant="secondary" onClick={settleBidCircle} disabled={busy || !isConnected}>Settle</Button>
        </div>
        {!bidSalt && (
          <p className="mt-2 text-xs text-ink-2">
            Reveal becomes available after you commit in this tab — the salt is never sent to a server.
          </p>
        )}
        {bidCircle && (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Cycle</dt><dd className="mt-1 font-mono text-sm tabular-nums">{bidCircle.cycle.toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Collected / target</dt><dd className="mt-1 font-mono text-sm tabular-nums">{bidCircle.collected.toString()} / {(bidCircle.capacity * bidCircle.contribution).toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Patience pool</dt><dd className="mt-1"><MoneyValue kobo={bidCircle.patiencePool} /></dd></div>
            <div><dt className="text-xs text-ink-2">You</dt><dd className="mt-1 font-mono text-sm">{bidCircle.isMember ? (bidCircle.hasTaken ? "took pot" : "member") : "not joined"}</dd></div>
          </dl>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader title="Market cards" subtitle="Designed preview — live card state requires the indexed registry" />
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MarketCardBox state="partial" amount={50000n} target={100000n}>
            <p className="mt-2 text-xs text-ink-2">KADI · Full household</p>
            <p className="mt-0.5 text-xs text-ink-2">25kg rice · 3 paints garri · 12.5kg beans · 4L veg oil</p>
          </MarketCardBox>
          <MarketCardBox state="open">
            <p className="mt-2 text-xs text-ink-2">Family · 2kg sugar</p>
          </MarketCardBox>
          <MarketCardBox state="paid">
            <p className="mt-2 text-xs text-ink-2">Student · 5kg rice</p>
          </MarketCardBox>
          <MarketCardBox state="food_only">
            <p className="mt-2 text-xs text-ink-2">Personal · 2L veg oil</p>
          </MarketCardBox>
        </div>
      </Card>

      <ApprovalModal
        open={approvalOpen}
        onClose={() => setApprovalOpen(false)}
        title="Agent wants to mark boxes"
        source={`available wallet · ${markKobo ? (Number(markKobo) / 100).toLocaleString("en-NG") : fbMark} NGN`}
        policy="5,000 NGN/day · food-only cap · allowed card"
        chain="FoodBarnVault → food_pool 90% / 7% treasury + 3% reserve"
        anchor="receipt confirmed"
        onApprove={markBoxes}
      />
    </div>
  );
}
