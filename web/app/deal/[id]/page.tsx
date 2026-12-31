"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { Hex } from "viem";
import { Warning, ArrowLeft, NotePencil, ArrowDown, Gavel, ArrowClockwise } from "@phosphor-icons/react";
import { toast } from "sonner";
import { escrowAbi, CONTRACTS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { formatNaira } from "@/lib/money-format";
import { buildTimeline, availableActions, type DealSnapshot, type DealStatus } from "@/lib/deal-timeline";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button, LinkButton } from "@/components/ui/Button";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";
import { MoneyState, phaseOfStatus } from "@/components/ui/MoneyState";
import { DealTimeline } from "@/components/deal/DealTimeline";
import { HandoverCode } from "@/components/deal/HandoverCode";
import { ConfirmRelease } from "@/components/deal/ConfirmRelease";
import { DisputePanel, type DisputeState } from "@/components/deal/DisputePanel";
import { readPostDisputeRuling } from "@/lib/post-dispute";
import { errorText } from "@/lib/validate";
import { useSignIn } from "@/components/shell/SignInProvider";

const POLL_MS = 10_000;

function statusMeta(status: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (status) {
    case 1: return { label: "Escrow held", icon: "lock", tone: "positive" };
    case 2: return { label: "Disputed", icon: "warning", tone: "negative" };
    case 3: return { label: "Settled", icon: "verified", tone: "positive" };
    case 4: return { label: "Refunded", icon: "clock", tone: "neutral" };
    case 5: return { label: "Cancelled", icon: "clock", tone: "neutral" };
    default: return { label: "Awaiting funding", icon: "clock", tone: "warning" };
  }
}

/// Deal detail page (BuyChat 3.0 plan P0 §2): the order lifecycle, derived entirely
/// from on-chain state. Timeline, handover code, and actions all read the chain -
/// nothing here is optimistic, and nothing is ever labelled "paid" before the chain says so.
export default function DealPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const { openSignIn } = useSignIn();

  const [snap, setSnap] = useState<DealSnapshot | null>(null);
  const [buyer, setBuyer] = useState<string | null>(null);
  const [seller, setSeller] = useState<string | null>(null);
  const [disputeState, setDisputeState] = useState<DisputeState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [refundable, setRefundable] = useState<bigint>(0n);
  const [createdAt, setCreatedAt] = useState<bigint>(0n);
  const [unfundedTtl, setUnfundedTtl] = useState<bigint>(30n * 86400n);

  // agreementId is a bytes32 hex string (0x + 64 hex chars).
  const validId = /^0x[0-9a-fA-F]{64}$/.test(id);

  const load = useCallback(async () => {
    if (!publicClient || !validId) return;
    try {
      const agreement = (await publicClient.readContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "getAgreement",
        args: [id as Hex],
      })) as {
        buyer: string;
        seller: string;
        milestones: { amount: bigint; released: boolean }[];
        fundedAmount: bigint;
        totalMilestone: bigint;
        fee: bigint;
        releasedAmount: bigint;
        autoReleaseAt: bigint;
        createdAt: bigint;
        status: number;
      };
      const [holdback, settledAt, holdbackReleased, postDisputed, postWindow, refundableAmt, ttl] = await Promise.all([
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "holdbackOf", args: [id as Hex] }) as Promise<bigint>,
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "settledAtOf", args: [id as Hex] }) as Promise<bigint>,
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "holdbackReleased", args: [id as Hex] }) as Promise<boolean>,
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postDisputed", args: [id as Hex] }) as Promise<boolean>,
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postCompletionWindow" }) as Promise<bigint>,
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "refundableOf", args: [id as Hex] }) as Promise<bigint>,
        publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "unfundedTtl" }) as Promise<bigint>,
      ]);
      setBuyer(agreement.buyer);
      setSeller(agreement.seller);
      setCreatedAt(agreement.createdAt ?? 0n);
      setRefundable(refundableAmt);
      setUnfundedTtl(ttl);
      setSnap({
        status: agreement.status as DealStatus,
        milestones: agreement.milestones.map((m) => ({ amountKobo: m.amount.toString(), released: m.released })),
        fundedAmountKobo: agreement.fundedAmount.toString(),
        feeKobo: agreement.fee.toString(),
        releasedAmountKobo: agreement.releasedAmount.toString(),
        totalMilestoneKobo: agreement.totalMilestone.toString(),
        autoReleaseAt: agreement.autoReleaseAt.toString(),
        settledAt: settledAt.toString(),
        postCompletionWindowSec: postWindow.toString(),
        holdbackKobo: holdback.toString(),
        holdbackReleased,
        postDisputed,
      });

      // Dispute state (BuyChat 3.0 plan P2 §7) - read alongside the deal snapshot.
      const [postDisputeRaiser, holdbackForfeited, disputeBond, postDisputeFee, paidDisputeFee, postRuling] =
        await Promise.all([
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postDisputeRaiser", args: [id as Hex] }) as Promise<string>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "holdbackForfeited", args: [id as Hex] }) as Promise<boolean>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "disputeBond" }) as Promise<bigint>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postDisputeFee" }) as Promise<bigint>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "paidDisputeFee", args: [id as Hex] }) as Promise<bigint>,
          readPostDisputeRuling(publicClient, id as Hex),
        ]);
      const ZERO = "0x0000000000000000000000000000000000000000";
      const raiserSanctioned =
        postDisputeRaiser !== ZERO
          ? ((await publicClient.readContract({
              address: CONTRACTS.escrow,
              abi: escrowAbi,
              functionName: "sanctioned",
              args: [postDisputeRaiser as Hex],
            })) as boolean)
          : false;
      setDisputeState({
        mainDisputeOpen: agreement.status === 2,
        postDisputeOpen: postDisputed,
        postDisputeRaiser: postDisputeRaiser === ZERO ? null : postDisputeRaiser.toLowerCase(),
        buyerWins: agreement.status === 4 ? true : agreement.status === 3 ? false : null,
        postRuling: postDisputed ? null : postRuling,
        holdbackForfeited,
        raiserSanctioned,
        disputeBondKobo: disputeBond.toString(),
        postDisputeFeeKobo: postDisputeFee.toString(),
        paidDisputeFeeKobo: paidDisputeFee.toString(),
        holdbackKobo: holdback.toString(),
      });

      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "read failed");
    }
  }, [publicClient, id, validId]);

  // Poll while the page is open - the chain is the source of truth, so the UI follows it.
  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  // Tick the clock once per second so countdowns and window states stay honest.
  useEffect(() => {
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const role: "buyer" | "seller" | "other" = useMemo(() => {
    if (!account || !snap) return "other";
    const a = account.toLowerCase();
    if (buyer && a === buyer.toLowerCase()) return "buyer";
    if (seller && a === seller.toLowerCase()) return "seller";
    return "other";
  }, [account, buyer, seller]);

  const timeline = useMemo(
    () => (snap ? buildTimeline(snap, nowSec) : []),
    [snap, nowSec],
  );
  const actions = useMemo(
    () => (snap ? availableActions(snap, role, nowSec) : []),
    [snap, role, nowSec],
  );

  async function write(functionName: string, args: unknown[], label: string) {
    if (!ready || !account || !walletClient || !publicClient) {
      const msg = "Sign in first.";
      setError(msg);
      toast.error(msg);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: functionName as never,
        account: account,
        args: args as never,
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      await load();
      if (receipt.status === "success") {
        toast.success(`${label} confirmed on-chain`, {
          description: `tx ${hash.slice(0, 14)}…`,
        });
      } else {
        const msg = "The transaction didn’t go through.";
        setError(msg);
        toast.error(`${label} reverted`, { description: msg });
      }
    } catch (e) {
      const msg = errorText(e, "transaction failed");
      setError(msg);
      toast.error(`${label} failed`, { description: msg });
    } finally {
      setBusy(false);
    }
  }

  function nextMilestoneSeq(): number {
    if (!snap) return 0;
    const idx = snap.milestones.findIndex((m) => !m.released);
    return idx === -1 ? 0 : idx;
  }

  if (!validId) {
    return (
      <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
        <Card className="p-6 text-center">
          <p className="text-sm font-medium text-ink">That deal link isn’t valid</p>
          <p className="mt-1 text-xs text-ink-2">
            The agreement id is missing or incomplete. Nothing was changed or signed.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <LinkButton href="/" variant="secondary" size="sm">
              Back to shop
            </LinkButton>
            {!isConnected && (
              <Button size="sm" onClick={openSignIn}>
                Sign in
              </Button>
            )}
          </div>
        </Card>
      </main>
    );
  }

  if (!snap) {
    return (
      <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
        <Card className="p-6 text-center">
          {error ? (
            <>
              <p className="text-sm font-medium text-ink">We couldn’t open that deal</p>
              <p className="mt-1 text-xs text-ink-2">
                The chain read failed. Your money and deals are untouched — check your connection
                and try again.
              </p>
              <p className="mt-2 text-xs text-negative">{error}</p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <Button size="sm" onClick={() => void load()}>
                  Try again
                </Button>
                <LinkButton href="/" variant="secondary" size="sm">
                  Back to shop
                </LinkButton>
                {!isConnected && (
                  <Button size="sm" variant="secondary" onClick={openSignIn}>
                    Sign in
                  </Button>
                )}
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-2">Checking your records…</p>
          )}
        </Card>
      </main>
    );
  }

  const meta = statusMeta(snap.status);
  // Status 4 books the refundable credit on-chain; it isn't "refunded" until
  // the buyer actually claims it - label it honestly while a claim is pending.
  if (snap.status === 4 && refundable > 0n) meta.label = "Refund due";
  const seq = nextMilestoneSeq();
  const nextMilestone = snap.milestones[seq];
  const releaseAmount = nextMilestone ? BigInt(nextMilestone.amountKobo) : 0n;
  const heldAmount = BigInt(snap.fundedAmountKobo) - BigInt(snap.releasedAmountKobo);
  const isParty = role === "buyer" || role === "seller";
  const canCancelUnfunded =
    snap.status === 0 &&
    isParty &&
    createdAt > 0n &&
    unfundedTtl > 0n &&
    BigInt(nowSec) >= createdAt + unfundedTtl;
  const canClaimRefund = snap.status === 4 && role === "buyer" && refundable > 0n;

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <Link
        href="/"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-2 hover:text-ink"
      >
        <ArrowLeft size={14} /> Back
      </Link>

      <div className="mb-6 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="eyebrow">Deal room</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Deal</h1>
          <p className="mt-1 break-all font-mono text-xs text-ink-2">{id}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void load()}
            disabled={busy}
            aria-label="Refresh deal from chain"
          >
            <ArrowClockwise size={14} /> Refresh
          </Button>
          <StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>
        </div>
      </div>

      {error && (
        <p className="mb-4 flex items-center gap-1.5 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          <Warning size={15} /> {error}
        </p>
      )}

      <div className="space-y-5">
        <Card className="p-5">
          <CardHeader title="Money state" />
          <div className="mt-3">
            <MoneyState
              phase={phaseOfStatus(snap.status, BigInt(snap.releasedAmountKobo))}
              fundedAmount={BigInt(snap.fundedAmountKobo)}
              releasedAmount={BigInt(snap.releasedAmountKobo)}
            />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-ink-2">Funded</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(BigInt(snap.fundedAmountKobo))}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Fee (held)</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(BigInt(snap.feeKobo))}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Released</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(BigInt(snap.releasedAmountKobo))}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Holdback</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(BigInt(snap.holdbackKobo))}</dd>
            </div>
          </dl>
        </Card>

        <Card className="p-5">
          <CardHeader title="Timeline" />
          <div className="mt-4">
            <DealTimeline steps={timeline} />
          </div>
        </Card>

        {disputeState && (disputeState.mainDisputeOpen || disputeState.postDisputeOpen || disputeState.buyerWins !== null || disputeState.postRuling !== null) && (
          <DisputePanel state={disputeState} role={role} />
        )}

        {snap.status !== 0 && snap.status !== 4 && snap.status !== 5 && (
          <Card className="p-5">
            <CardHeader title="Handover" />
            <div className="mt-4">
              <HandoverCode agreementId={id} />
            </div>
          </Card>
        )}

        {(actions.length > 0 || canCancelUnfunded || canClaimRefund || snap.status === 2) && (
          <Card className="p-5">
            <CardHeader title="Actions" subtitle={busy ? "Waiting for confirmation…" : "Actions appear once they finish"} />
            <div className="mt-4 flex flex-wrap gap-2">
              {actions.includes("approve-milestone") && nextMilestone && (
                <Button variant="positive" size="sm" onClick={() => setConfirmOpen(true)} disabled={busy}>
                  Confirm receipt of milestone {seq + 1}
                </Button>
              )}
              {actions.includes("auto-release") && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void write("autoReleaseAfterWindow", [id as Hex, BigInt(seq)], "Auto-release")}
                >
                  Auto-release (window passed)
                </Button>
              )}
              {actions.includes("raise-dispute") && (
                <LinkButton href={`/deal/${id}/dispute`} variant="danger" size="sm" disabled={busy}>
                    <Gavel size={14} /> Raise dispute
                  </LinkButton>
              )}
              {snap.status === 2 && (
                <LinkButton href={`/deal/${id}/dispute`} variant="secondary" size="sm">
                    <Gavel size={14} /> View dispute
                  </LinkButton>
              )}
              {actions.includes("release-holdback") && (
                <Button
                  variant="positive"
                  size="sm"
                  disabled={busy}
                  onClick={() => void write("releaseHoldback", [id as Hex], "Holdback release")}
                >
                  Release holdback
                </Button>
              )}
              {actions.includes("raise-post-dispute") && (
                <LinkButton href={`/deal/${id}/dispute`} variant="danger" size="sm" disabled={busy}>
                    <Gavel size={14} /> Dispute holdback
                  </LinkButton>
              )}
              {canClaimRefund && (
                <Button
                  variant="positive"
                  size="sm"
                  disabled={busy}
                  onClick={() => void write("claimRefund", [id as Hex], "Refund claim")}
                >
                  <ArrowDown size={14} /> Claim refund · {formatNaira(refundable)}
                </Button>
              )}
              {canCancelUnfunded && (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => void write("cancelUnfunded", [id as Hex], "Unfunded cancellation")}
                >
                  <NotePencil size={14} /> Cancel unfunded deal
                </Button>
              )}
            </div>
            {snap.status === 0 && isParty && !canCancelUnfunded && (
              <p className="mt-3 text-xs text-ink-2">
                No money has moved. Either party can cancel this unfunded agreement after the{" "}
                {Number(unfundedTtl / 86400n)}-day expiry window.
              </p>
            )}
            {canClaimRefund && (
              <p className="mt-3 text-xs text-ink-2">
                You won the dispute. Claim the refundable {formatNaira(refundable)} back to your wallet.
              </p>
            )}
            {!isConnected && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-2">
                <Warning size={13} /> Sign in to act on this deal.
              </p>
            )}
          </Card>
        )}
      </div>

      <ConfirmRelease
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        busy={busy}
        milestoneNumber={seq + 1}
        releaseAmount={releaseAmount}
        heldAmount={heldAmount}
        onConfirm={async () => {
          setConfirmOpen(false);
          await write("approveMilestone", [id as Hex, BigInt(seq), "0x"], "Milestone release");
        }}
      />
    </main>
  );
}
