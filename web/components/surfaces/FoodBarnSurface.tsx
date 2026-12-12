"use client";

import { useState } from "react";
import { decodeEventLog, type Address, type Hex } from "viem";
import { foodbarnAbi, circleAbi, slotTradeAbi, bidCircleAbi, CONTRACTS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { nairaToKobo } from "@/lib/money-format";
import { discountCommitment, randomBytes32 } from "@/lib/hash";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { MoneyValue } from "@/components/ui/MoneyValue";
import { MarketCardBox } from "@/components/ui/MarketCardBox";
import { ApprovalModal } from "@/components/ui/ApprovalModal";

const SLOT_STATUS = ["OPEN", "BID", "ACCEPTED", "DECLINED", "FROZEN"] as const;

/// FoodBarn surface (UI §7): wallet balance, group pot, Ajo circle, and slot trading.
/// The market-card grid is a designed preview — card state comes from the FoodBarnVault
/// once the on-chain card registry is indexed.
export default function FoodBarnSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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

  function fail(msg: string) { setError(msg); }

  async function loadFoodBarn() {
    if (!account || !publicClient) return;
    try {
      const bal = (await publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "balanceOf", args: [account] })) as [bigint, bigint, bigint, bigint];
      setFb({ available: bal[0], foodPool: bal[1], foodOnly: bal[2], pendingFee: bal[3] });
    } catch (e: any) { fail(e?.message ?? "foodbarn read failed"); }
  }

  async function markBoxes() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "markBoxes", account: account!, args: [nairaToKobo(fbMark)] });
      await loadFoodBarn();
    } catch (e: any) { fail(e?.message ?? "mark failed"); } finally { setBusy(false); }
  }

  async function refundFoodBarn() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "refund", account: account!, args: [] });
      await loadFoodBarn();
    } catch (e: any) { fail(e?.message ?? "refund failed"); } finally { setBusy(false); }
  }

  async function loadPot() {
    if (!publicClient) return;
    try {
      const [unitTarget, currentPot, unlockedUnits] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unitTarget" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "currentPot" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unlockedUnits" }),
      ]);
      setPot({ unitTarget: unitTarget as bigint, currentPot: currentPot as bigint, unlockedUnits: unlockedUnits as bigint });
    } catch (e: any) { fail(e?.message ?? "pot read failed"); }
  }

  async function contributeToPot() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "contributeToPot", account: account!, args: [nairaToKobo(potAmount)] });
      await loadPot();
    } catch (e: any) { fail(e?.message ?? "contribute failed"); } finally { setBusy(false); }
  }

  async function loadCircle() {
    if (!publicClient || !account) return;
    try {
      const [cycle, collected, capacity, contribution, totalPaidOut, hasTaken] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "cycle" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "collected" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "capacity" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "contribution" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "totalPaidOut" }),
        publicClient.readContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "hasTaken", args: [account] }),
      ]);
      setCircle({ cycle: cycle as bigint, collected: collected as bigint, capacity: capacity as bigint, contribution: contribution as bigint, totalPaidOut: totalPaidOut as bigint, hasTaken: hasTaken as boolean });
    } catch (e: any) { fail(e?.message ?? "circle read failed"); }
  }

  async function joinCircle() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "join", account: account!, args: [] });
      await loadCircle();
    } catch (e: any) { fail(e?.message ?? "join failed"); } finally { setBusy(false); }
  }

  async function settleCircle() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "settle", account: account!, args: [] });
      await loadCircle();
    } catch (e: any) { fail(e?.message ?? "settle failed"); } finally { setBusy(false); }
  }

  async function loadSlotBalance() {
    if (!account || !publicClient) return;
    try {
      const b = await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "balances", args: [account] });
      setSlotBalance(b as bigint);
    } catch (e: any) { fail(e?.message ?? "slot balance read failed"); }
  }

  async function loadSlot() {
    if (!publicClient) return;
    try {
      const s = (await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "slots", args: [BigInt(slotId)] })) as [Address, bigint, Address, bigint, bigint, number];
      setSlot({ seller: s[0], askPrice: s[1], bidder: s[2], bid: s[3], bidFee: s[4], status: s[5] });
    } catch (e: any) { fail(e?.message ?? "slot read failed"); }
  }

  async function listSlot() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "listSlot", account: account!, args: [nairaToKobo(slotAsk)] });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: slotTradeAbi, data: log.data, topics: log.topics });
          if (d.eventName === "SlotListed") { setSlotId((d.args as any).slotId.toString()); break; }
        } catch { /* not this log */ }
      }
      await loadSlotBalance();
    } catch (e: any) { fail(e?.message ?? "list failed"); } finally { setBusy(false); }
  }

  async function bidSlot() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "bidOnSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot(); await loadSlotBalance();
    } catch (e: any) { fail(e?.message ?? "bid failed"); } finally { setBusy(false); }
  }

  async function acceptSlot() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "acceptSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot(); await loadSlotBalance();
    } catch (e: any) { fail(e?.message ?? "accept failed"); } finally { setBusy(false); }
  }

  async function declineSlot() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "declineSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot();
    } catch (e: any) { fail(e?.message ?? "decline failed"); } finally { setBusy(false); }
  }

  async function freezeSlot() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "freezeSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot();
    } catch (e: any) { fail(e?.message ?? "freeze failed"); } finally { setBusy(false); }
  }

  async function loadBidCircle() {
    if (!publicClient || !account) return;
    try {
      const [cycle, collected, capacity, contribution, totalPaidOut, patiencePool, isMember, hasTaken] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "cycle" }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "collected" }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "capacity" }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "contribution" }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "totalPaidOut" }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "patiencePool" }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "isMember", args: [account] }),
        publicClient.readContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "hasTaken", args: [account] }),
      ]);
      setBidCircle({ cycle: cycle as bigint, collected: collected as bigint, capacity: capacity as bigint, contribution: contribution as bigint, totalPaidOut: totalPaidOut as bigint, patiencePool: patiencePool as bigint, isMember: isMember as boolean, hasTaken: hasTaken as boolean });
    } catch (e: any) { fail(e?.message ?? "bid circle read failed"); }
  }

  async function joinBidCircle() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "join", account: account!, args: [] });
      await loadBidCircle();
    } catch (e: any) { fail(e?.message ?? "join failed"); } finally { setBusy(false); }
  }

  async function commitBidCircle() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      const salt = randomBytes32();
      setBidSalt(salt);
      const commitment = discountCommitment(nairaToKobo(bidDiscount), salt);
      await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "commitBid", account: account!, args: [commitment] });
      await loadBidCircle();
    } catch (e: any) { fail(e?.message ?? "commit failed"); } finally { setBusy(false); }
  }

  async function revealBidCircle() {
    if (!ready || !bidSalt) return fail("Commit a bid first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "revealBid", account: account!, args: [nairaToKobo(bidDiscount), bidSalt] });
      setBidSalt(null);
      await loadBidCircle();
    } catch (e: any) { fail(e?.message ?? "reveal failed"); } finally { setBusy(false); }
  }

  async function settleBidCircle() {
    if (!ready) return fail("Connect a wallet first.");
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.bidCircle, abi: bidCircleAbi, functionName: "settle", account: account!, args: [] });
      await loadBidCircle();
    } catch (e: any) { fail(e?.message ?? "settle failed"); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-5">
      {error && (
        <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          {error}
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="Wallet" action={<Button size="sm" variant="secondary" onClick={loadFoodBarn}>Load</Button>} />
        {fb ? (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Available</dt><dd className="mt-1"><MoneyValue kobo={fb.available} /></dd></div>
            <div><dt className="text-xs text-ink-2">Food pool</dt><dd className="mt-1"><MoneyValue kobo={fb.foodPool} /></dd></div>
            <div><dt className="text-xs text-ink-2">Food-only</dt><dd className="mt-1"><MoneyValue kobo={fb.foodOnly} /></dd></div>
            <div><dt className="text-xs text-ink-2">Pending fee</dt><dd className="mt-1"><MoneyValue kobo={fb.pendingFee} /></dd></div>
          </dl>
        ) : (
          <p className="mt-3 text-sm text-ink-2">Connect a wallet and load your FoodBarn balance.</p>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Mark boxes (NGN)">
            <Input value={fbMark} onChange={(e) => setFbMark(e.target.value)} inputMode="decimal" />
          </Field>
          <Button onClick={() => setApprovalOpen(true)} disabled={busy || !isConnected}>Mark boxes</Button>
          <Button variant="danger" onClick={refundFoodBarn} disabled={busy || !isConnected}>Refund unused</Button>
        </div>
      </Card>

      <Card className="p-5">
        <CardHeader title="Group pot" action={<Button size="sm" variant="secondary" onClick={loadPot}>Load</Button>} />
        {pot && (
          <dl className="mt-4 grid grid-cols-3 gap-4">
            <div><dt className="text-xs text-ink-2">Unit target</dt><dd className="mt-1 font-mono text-sm tabular-nums">{pot.unitTarget.toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Current pot</dt><dd className="mt-1"><MoneyValue kobo={pot.currentPot} /></dd></div>
            <div><dt className="text-xs text-ink-2">Unlocked units</dt><dd className="mt-1 font-mono text-sm tabular-nums">{pot.unlockedUnits.toString()}</dd></div>
          </dl>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Contribute (NGN)">
            <Input value={potAmount} onChange={(e) => setPotAmount(e.target.value)} inputMode="decimal" />
          </Field>
          <Button variant="gold" onClick={contributeToPot} disabled={busy || !isConnected}>Contribute</Button>
        </div>
      </Card>

      <Card className="p-5">
        <CardHeader title="Circle (Ajo)" action={<Button size="sm" variant="secondary" onClick={loadCircle}>Load</Button>} />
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
        <CardHeader title="Slot trading" action={<Button size="sm" variant="secondary" onClick={loadSlotBalance}>Load balance</Button>} />
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Ask price (NGN)">
            <Input value={slotAsk} onChange={(e) => setSlotAsk(e.target.value)} inputMode="decimal" />
          </Field>
          <Button onClick={listSlot} disabled={busy || !isConnected}>List slot</Button>
          <Field label="Slot #">
            <Input value={slotId} onChange={(e) => setSlotId(e.target.value)} inputMode="numeric" />
          </Field>
          <Button variant="secondary" onClick={loadSlot}>Load slot</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={bidSlot} disabled={busy || !isConnected}>Bid</Button>
          <Button variant="positive" onClick={acceptSlot} disabled={busy || !isConnected}>Accept</Button>
          <Button variant="danger" onClick={declineSlot} disabled={busy || !isConnected}>Decline</Button>
          <Button variant="secondary" onClick={freezeSlot} disabled={busy || !isConnected}>Freeze</Button>
        </div>
        {slotBalance !== null && (
          <p className="mt-3 text-sm text-ink-2">Your balance: <span className="font-mono tabular-nums">{slotBalance.toString()}</span> kobo</p>
        )}
        {slot && (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div><dt className="text-xs text-ink-2">Seller</dt><dd className="mt-1 break-all font-mono text-xs">{slot.seller}</dd></div>
            <div><dt className="text-xs text-ink-2">Ask</dt><dd className="mt-1"><MoneyValue kobo={slot.askPrice} /></dd></div>
            <div><dt className="text-xs text-ink-2">Bidder</dt><dd className="mt-1 break-all font-mono text-xs">{slot.bidder === "0x0000000000000000000000000000000000000000" ? "—" : slot.bidder}</dd></div>
            <div><dt className="text-xs text-ink-2">Bid</dt><dd className="mt-1"><MoneyValue kobo={slot.bid} /></dd></div>
            <div><dt className="text-xs text-ink-2">Bid fee</dt><dd className="mt-1"><MoneyValue kobo={slot.bidFee} /></dd></div>
            <div><dt className="text-xs text-ink-2">Status</dt><dd className="mt-1 font-mono text-sm">{SLOT_STATUS[slot.status] ?? slot.status}</dd></div>
          </dl>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader title="Bid circle (sealed-bid Ajo)" action={<Button size="sm" variant="secondary" onClick={loadBidCircle}>Load</Button>} />
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={joinBidCircle} disabled={busy || !isConnected}>Join</Button>
          <Field label="Discount (NGN)">
            <Input value={bidDiscount} onChange={(e) => setBidDiscount(e.target.value)} inputMode="decimal" />
          </Field>
          <Button onClick={commitBidCircle} disabled={busy || !isConnected}>Commit bid</Button>
          <Button variant="positive" onClick={revealBidCircle} disabled={busy || !bidSalt}>Reveal</Button>
          <Button variant="secondary" onClick={settleBidCircle} disabled={busy || !isConnected}>Settle</Button>
        </div>
        {bidCircle && (
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Cycle</dt><dd className="mt-1 font-mono text-sm tabular-nums">{bidCircle.cycle.toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Collected / target</dt><dd className="mt-1 font-mono text-sm tabular-nums">{bidCircle.collected.toString()} / {(bidCircle.capacity * bidCircle.contribution).toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">Patience pool</dt><dd className="mt-1 font-mono text-sm tabular-nums">{bidCircle.patiencePool.toString()}</dd></div>
            <div><dt className="text-xs text-ink-2">You</dt><dd className="mt-1 font-mono text-sm">{bidCircle.isMember ? (bidCircle.hasTaken ? "took pot" : "member") : "not joined"}</dd></div>
          </dl>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader title="Market cards" />
        <p className="mt-1 text-sm text-ink-2">
          Card state comes from the FoodBarnVault card registry — this grid renders the
          design (§4.5 / §7).
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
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
        source={`available wallet · ${fbMark} NGN`}
        policy="5,000 NGN/day · food-only cap · allowed card"
        chain="FoodBarnVault → food_pool 90% / 7% treasury + 3% reserve"
        anchor="receipt confirmed"
        onApprove={markBoxes}
      />
    </div>
  );
}
