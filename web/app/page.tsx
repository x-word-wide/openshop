"use client";

import { useState } from "react";
import { decodeEventLog, type Address, type Hex } from "viem";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, useWalletClient, usePublicClient } from "wagmi";
import {
  escrowAbi,
  foodbarnAbi,
  circleAbi,
  slotTradeAbi,
  CONTRACTS,
  CHAIN_ID,
  nairaToKobo,
  koboToNaira,
  EMPTY_BYTES32,
} from "@/lib/contracts";
import ChatDeal from "@/components/ChatDeal";

type StatusName = "NONE" | "FUNDED" | "DISPUTED" | "SETTLED" | "REFUNDED";

export default function Page() {
  const { address: account, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [agreementId, setAgreementId] = useState<Hex | null>(null);
  const [agreement, setAgreement] = useState<{
    status: number;
    fundedAmount: bigint;
    fee: bigint;
    releasedAmount: bigint;
  } | null>(null);

  // form
  const [seller, setSeller] = useState<Address>("0x000000000000000000000000000000000000dEaD");
  const [amountNaira, setAmountNaira] = useState("9900");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  // FoodBarn
  const [fb, setFb] = useState<{
    available: bigint;
    foodPool: bigint;
    foodOnly: bigint;
    pendingFee: bigint;
  } | null>(null);
  const [fbMark, setFbMark] = useState("5000");

  function requireReady() {
    if (!account || !walletClient || !publicClient) {
      setError("Connect a wallet first.");
      return false;
    }
    return true;
  }

  async function createAgreement() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      const amount = nairaToKobo(amountNaira);
      const milestone = {
        amount,
        dueDateHash: EMPTY_BYTES32,
        proofHash: EMPTY_BYTES32,
        released: false,
      };
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account: account!,
        args: [
          account!,
          seller,
          [milestone],
          BigInt(feeBps),
          BigInt(Number(windowDays) * 86400),
          EMPTY_BYTES32,
        ],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (decoded.eventName === "Created") {
            const args = decoded.args as unknown as { agreementId: Hex };
            setAgreementId(args.agreementId);
            await loadAgreement(args.agreementId);
            break;
          }
        } catch {
          /* not the Created log */
        }
      }
    } catch (e: any) {
      setError(e?.message ?? "createAgreement failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadAgreement(id: Hex) {
    if (!publicClient) return;
    try {
      const [fundedAmount, fee, releasedAmount, status] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "fundedAmountOf", args: [id] }),
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "feeOf", args: [id] }),
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "releasedAmountOf", args: [id] }),
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "statusOf", args: [id] }),
      ]);
      setAgreement({
        fundedAmount: fundedAmount as bigint,
        fee: fee as bigint,
        releasedAmount: releasedAmount as bigint,
        status: status as number,
      });
    } catch (e: any) {
      setError(e?.message ?? "read failed");
    }
  }

  async function approveMilestone() {
    if (!requireReady() || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "approveMilestone",
        account: account!,
        args: [agreementId, 0n, "0x"],
      });
      await loadAgreement(agreementId);
    } catch (e: any) {
      setError(e?.message ?? "approve failed");
    } finally {
      setBusy(false);
    }
  }

  async function raiseDispute() {
    if (!requireReady() || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "raiseDispute",
        account: account!,
        args: [agreementId],
      });
      await loadAgreement(agreementId);
    } catch (e: any) {
      setError(e?.message ?? "dispute failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadFoodBarn() {
    if (!account || !publicClient) return;
    try {
      const bal = (await publicClient.readContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "balanceOf",
        args: [account],
      })) as [bigint, bigint, bigint, bigint];
      setFb({ available: bal[0], foodPool: bal[1], foodOnly: bal[2], pendingFee: bal[3] });
    } catch (e: any) {
      setError(e?.message ?? "foodbarn read failed");
    }
  }

  async function markBoxes() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "markBoxes",
        account: account!,
        args: [nairaToKobo(fbMark)],
      });
      await loadFoodBarn();
    } catch (e: any) {
      setError(e?.message ?? "mark failed");
    } finally {
      setBusy(false);
    }
  }

  async function refundFoodBarn() {
    if (!requireReady()) return;
    setBusy(true);
    setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.foodbarn,
        abi: foodbarnAbi,
        functionName: "refund",
        account: account!,
        args: [],
      });
      await loadFoodBarn();
    } catch (e: any) {
      setError(e?.message ?? "refund failed");
    } finally {
      setBusy(false);
    }
  }

  const statusNames: StatusName[] = ["NONE", "FUNDED", "DISPUTED", "SETTLED", "REFUNDED"];
  const slotStatusNames = ["OPEN", "BID", "ACCEPTED", "DECLINED", "FROZEN"];

  // ---- Circle (no-bid ROSCA) ----
  const [circleState, setCircleState] = useState<{
    cycle: bigint; collected: bigint; capacity: bigint; contribution: bigint; totalPaidOut: bigint; hasTaken: boolean;
  } | null>(null);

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
      setCircleState({ cycle: cycle as bigint, collected: collected as bigint, capacity: capacity as bigint, contribution: contribution as bigint, totalPaidOut: totalPaidOut as bigint, hasTaken: hasTaken as boolean });
    } catch (e: any) { setError(e?.message ?? "circle read failed"); }
  }

  async function joinCircle() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "join", account: account!, args: [] });
      await loadCircle();
    } catch (e: any) { setError(e?.message ?? "join failed"); } finally { setBusy(false); }
  }

  async function settleCircle() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.circle, abi: circleAbi, functionName: "settle", account: account!, args: [] });
      await loadCircle();
    } catch (e: any) { setError(e?.message ?? "settle failed"); } finally { setBusy(false); }
  }

  // ---- Group pot ----
  const [potState, setPotState] = useState<{ unitTarget: bigint; currentPot: bigint; unlockedUnits: bigint } | null>(null);
  const [potAmount, setPotAmount] = useState("5000");

  // ---- Slot trading ----
  const [slotBalance, setSlotBalance] = useState<bigint | null>(null);
  const [slotId, setSlotId] = useState("");
  const [slotAsk, setSlotAsk] = useState("");
  const [slot, setSlot] = useState<{ seller: Address; askPrice: bigint; bidder: Address; bid: bigint; bidFee: bigint; status: number } | null>(null);

  async function loadPot() {
    if (!publicClient) return;
    try {
      const [unitTarget, currentPot, unlockedUnits] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unitTarget" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "currentPot" }),
        publicClient.readContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "unlockedUnits" }),
      ]);
      setPotState({ unitTarget: unitTarget as bigint, currentPot: currentPot as bigint, unlockedUnits: unlockedUnits as bigint });
    } catch (e: any) { setError(e?.message ?? "pot read failed"); }
  }

  async function contributeToPot() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.foodbarn, abi: foodbarnAbi, functionName: "contributeToPot", account: account!, args: [nairaToKobo(potAmount)] });
      await loadPot();
    } catch (e: any) { setError(e?.message ?? "contribute failed"); } finally { setBusy(false); }
  }

  // ---- Slot trading ----
  async function loadSlotBalance() {
    if (!account || !publicClient) return;
    try {
      const b = await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "balances", args: [account] });
      setSlotBalance(b as bigint);
    } catch (e: any) { setError(e?.message ?? "slot balance read failed"); }
  }

  async function loadSlot() {
    if (!publicClient) return;
    try {
      const s = (await publicClient.readContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "slots", args: [BigInt(slotId)] })) as [Address, bigint, Address, bigint, bigint, number];
      setSlot({ seller: s[0], askPrice: s[1], bidder: s[2], bid: s[3], bidFee: s[4], status: s[5] });
    } catch (e: any) { setError(e?.message ?? "slot read failed"); }
  }

  async function listSlot() {
    if (!requireReady()) return;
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
    } catch (e: any) { setError(e?.message ?? "list failed"); } finally { setBusy(false); }
  }

  async function bidSlot() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "bidOnSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot(); await loadSlotBalance();
    } catch (e: any) { setError(e?.message ?? "bid failed"); } finally { setBusy(false); }
  }

  async function acceptSlot() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "acceptSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot(); await loadSlotBalance();
    } catch (e: any) { setError(e?.message ?? "accept failed"); } finally { setBusy(false); }
  }

  async function declineSlot() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "declineSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot();
    } catch (e: any) { setError(e?.message ?? "decline failed"); } finally { setBusy(false); }
  }

  async function freezeSlot() {
    if (!requireReady()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.slotTrade, abi: slotTradeAbi, functionName: "freezeSlot", account: account!, args: [BigInt(slotId)] });
      await loadSlot();
    } catch (e: any) { setError(e?.message ?? "freeze failed"); } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto max-w-3xl p-6 font-sans">
      <header className="flex items-center justify-between border-b border-line pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">OpenShop</h1>
        <ConnectButton />
      </header>

      <section className="mt-6">
        <ChatDeal />
      </section>

      {!isConnected && (
        <p className="mt-4 text-sm text-ink-2">
          Connect a wallet (MetaMask, WalletConnect, or an in-app browser) on chain{" "}
          {CHAIN_ID}. Point <code>NEXT_PUBLIC_RPC_URL</code> at an Anvil node, or set{" "}
          <code>NEXT_PUBLIC_CHAIN_ID=84532</code> for Base Sepolia.
        </p>
      )}

      {error && (
        <p className="mt-4 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          {error}
        </p>
      )}

      <section className="mt-6 rounded-xl border border-line bg-white p-5">
        <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">New deal</h2>
        <div className="mt-4 grid grid-cols-2 gap-4">
          <label className="text-sm">
            <span className="block text-ink-2">Seller address</span>
            <input
              value={seller}
              onChange={(e) => setSeller(e.target.value as Address)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="text-sm">
            <span className="block text-ink-2">Amount (NGN)</span>
            <input
              value={amountNaira}
              onChange={(e) => setAmountNaira(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="text-sm">
            <span className="block text-ink-2">Fee (bps, 100 = 1%)</span>
            <input
              value={feeBps}
              onChange={(e) => setFeeBps(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
            />
          </label>
          <label className="text-sm">
            <span className="block text-ink-2">Dispute window (days)</span>
            <input
              value={windowDays}
              onChange={(e) => setWindowDays(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm"
            />
          </label>
        </div>
        <button
          onClick={createAgreement}
          disabled={busy || !isConnected}
          className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? "Signing…" : "Create agreement"}
        </button>
      </section>

      {agreementId && agreement && (
        <section className="mt-6 rounded-xl border border-line bg-white p-5">
          <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">Deal room</h2>
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{agreementId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-ink-2">Funded (kobo)</dt>
              <dd className="font-mono">{agreement.fundedAmount.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Fee (kobo)</dt>
              <dd className="font-mono">{agreement.fee.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Released (kobo)</dt>
              <dd className="font-mono">{agreement.releasedAmount.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Status</dt>
              <dd className="font-mono">{statusNames[agreement.status] ?? agreement.status}</dd>
            </div>
          </dl>
          <div className="mt-4 flex gap-3">
            <button
              onClick={approveMilestone}
              disabled={busy}
              className="rounded-lg border border-positive px-4 py-2 text-sm font-medium text-positive disabled:opacity-50"
            >
              Approve milestone
            </button>
            <button
              onClick={raiseDispute}
              disabled={busy}
              className="rounded-lg border border-negative px-4 py-2 text-sm font-medium text-negative disabled:opacity-50"
            >
              Raise dispute
            </button>
          </div>
        </section>
      )}

      <section className="mt-6 rounded-xl border border-line bg-white p-5">
        <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">FoodBarn</h2>
        <div className="mt-4 flex items-center gap-3">
          <input
            value={fbMark}
            onChange={(e) => setFbMark(e.target.value)}
            placeholder="Mark amount (NGN)"
            className="w-48 rounded-lg border border-line px-3 py-2 font-mono text-sm"
          />
          <button
            onClick={markBoxes}
            disabled={busy || !isConnected}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Mark boxes
          </button>
          <button
            onClick={loadFoodBarn}
            className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2"
          >
            Load balance
          </button>
          <button
            onClick={refundFoodBarn}
            disabled={busy || !isConnected}
            className="rounded-lg border border-negative px-4 py-2 text-sm font-medium text-negative disabled:opacity-50"
          >
            Refund unused
          </button>
        </div>
        {fb && (
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-ink-2">Available (kobo)</dt>
              <dd className="font-mono">{fb.available.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Food pool (kobo)</dt>
              <dd className="font-mono">{fb.foodPool.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Food-only (kobo)</dt>
              <dd className="font-mono">{fb.foodOnly.toString()}</dd>
            </div>
            <div>
              <dt className="text-ink-2">Pending fee (kobo)</dt>
              <dd className="font-mono">{fb.pendingFee.toString()}</dd>
            </div>
          </dl>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-line bg-white p-5">
        <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">Group pot</h2>
        <div className="mt-4 flex items-center gap-3">
          <input
            value={potAmount}
            onChange={(e) => setPotAmount(e.target.value)}
            placeholder="Contribute (NGN)"
            className="w-48 rounded-lg border border-line px-3 py-2 font-mono text-sm"
          />
          <button
            onClick={contributeToPot}
            disabled={busy || !isConnected}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Contribute
          </button>
          <button
            onClick={loadPot}
            className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2"
          >
            Load pot
          </button>
        </div>
        {potState && (
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-ink-2">Unit target</dt><dd className="font-mono">{potState.unitTarget.toString()}</dd></div>
            <div><dt className="text-ink-2">Current pot</dt><dd className="font-mono">{potState.currentPot.toString()}</dd></div>
            <div><dt className="text-ink-2">Unlocked units</dt><dd className="font-mono">{potState.unlockedUnits.toString()}</dd></div>
          </dl>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-line bg-white p-5">
        <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">Circle (Ajo)</h2>
        <div className="mt-4 flex items-center gap-3">
          <button
            onClick={joinCircle}
            disabled={busy || !isConnected}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Join circle
          </button>
          <button
            onClick={settleCircle}
            disabled={busy || !isConnected}
            className="rounded-lg border border-positive px-4 py-2 text-sm font-medium text-positive disabled:opacity-50"
          >
            Settle (longest waiter)
          </button>
          <button
            onClick={loadCircle}
            className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2"
          >
            Load circle
          </button>
        </div>
        {circleState && (
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-ink-2">Cycle</dt><dd className="font-mono">{circleState.cycle.toString()}</dd></div>
            <div><dt className="text-ink-2">Collected / target</dt><dd className="font-mono">{circleState.collected.toString()} / {(circleState.capacity * circleState.contribution).toString()}</dd></div>
            <div><dt className="text-ink-2">Paid out</dt><dd className="font-mono">{circleState.totalPaidOut.toString()}</dd></div>
            <div><dt className="text-ink-2">You took the pot</dt><dd className="font-mono">{circleState.hasTaken ? "yes" : "no"}</dd></div>
          </dl>
        )}
      </section>

      <section className="mt-6 rounded-xl border border-line bg-white p-5">
        <h2 className="text-sm font-medium uppercase tracking-wide text-ink-2">Slot trading</h2>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="text-sm">
            <span className="block text-ink-2">Ask price (NGN)</span>
            <input value={slotAsk} onChange={(e) => setSlotAsk(e.target.value)} className="mt-1 w-40 rounded-lg border border-line px-3 py-2 font-mono text-sm" />
          </label>
          <button onClick={listSlot} disabled={busy || !isConnected} className="mt-5 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50">List slot</button>
          <label className="text-sm">
            <span className="block text-ink-2">Slot #</span>
            <input value={slotId} onChange={(e) => setSlotId(e.target.value)} className="mt-1 w-40 rounded-lg border border-line px-3 py-2 font-mono text-sm" />
          </label>
          <button onClick={loadSlot} className="mt-5 rounded-lg border border-line px-4 py-2 text-sm text-ink-2">Load slot</button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button onClick={bidSlot} disabled={busy || !isConnected} className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Bid</button>
          <button onClick={acceptSlot} disabled={busy || !isConnected} className="rounded-lg border border-positive px-4 py-2 text-sm font-medium text-positive disabled:opacity-50">Accept</button>
          <button onClick={declineSlot} disabled={busy || !isConnected} className="rounded-lg border border-negative px-4 py-2 text-sm font-medium text-negative disabled:opacity-50">Decline</button>
          <button onClick={freezeSlot} disabled={busy || !isConnected} className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2 disabled:opacity-50">Freeze</button>
          <button onClick={loadSlotBalance} className="rounded-lg border border-line px-4 py-2 text-sm text-ink-2">Load balance</button>
        </div>
        {slotBalance !== null && (
          <p className="mt-3 text-sm text-ink-2">Your balance: <span className="font-mono">{slotBalance.toString()}</span> kobo</p>
        )}
        {slot && (
          <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div><dt className="text-ink-2">Seller</dt><dd className="break-all font-mono text-xs">{slot.seller}</dd></div>
            <div><dt className="text-ink-2">Ask (kobo)</dt><dd className="font-mono">{slot.askPrice.toString()}</dd></div>
            <div><dt className="text-ink-2">Bidder</dt><dd className="break-all font-mono text-xs">{slot.bidder === "0x0000000000000000000000000000000000000000" ? "—" : slot.bidder}</dd></div>
            <div><dt className="text-ink-2">Bid (kobo)</dt><dd className="font-mono">{slot.bid.toString()}</dd></div>
            <div><dt className="text-ink-2">Bid fee (kobo)</dt><dd className="font-mono">{slot.bidFee.toString()}</dd></div>
            <div><dt className="text-ink-2">Status</dt><dd className="font-mono">{slotStatusNames[slot.status] ?? slot.status}</dd></div>
          </dl>
        )}
      </section>

      <footer className="mt-10 border-t border-line pt-4 text-xs text-ink-2">
        <p>
          {koboToNaira(9900n)} reference. Money moves only after Anchor attestation +
          2-of-N signatures; the chain is the single source of truth.
        </p>
      </footer>
    </main>
  );
}
