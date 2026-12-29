"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { decodeEventLog, type Address, type Hex } from "viem";
import { CheckCircle, Warning, Timer, ArrowRight, ShieldCheck, NotePencil } from "@phosphor-icons/react";
import { escrowAbi, CONTRACTS, EMPTY_BYTES32 } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { formatNaira } from "@/lib/money-format";
import { parseAddress, parseNairaKobo, parseWholeNumber, errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Input";
import { MoneyState, phaseOfStatus } from "@/components/ui/MoneyState";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";
import { ReleaseWarningModal } from "@/components/ui/ReleaseWarningModal";
import { CommissionPanel } from "@/components/ui/CommissionPanel";
import { CancellationSheet } from "@/components/ui/CancellationSheet";
import ChatDeal from "@/components/ChatDeal";
import AgentConnect from "@/components/AgentConnect";
import InvitePanel from "./InvitePanel";

const STATUS_NAMES = ["NONE", "FUNDED", "DISPUTED", "SETTLED", "REFUNDED", "CANCELLED"] as const;
const RELEASE_WARNING_KEY = "openshop-release-warning-dismissed";

type AgreementState = {
  buyer: Address;
  seller: Address;
  status: number;
  fundedAmount: bigint;
  fee: bigint;
  releasedAmount: bigint;
  totalMilestone: bigint;
  autoReleaseAt: bigint;
  createdAt: bigint;
};

function statusMeta(status: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (status) {
    case 1: return { label: "Escrow held", icon: "lock", tone: "positive" };
    case 2: return { label: "Disputed", icon: "warning", tone: "negative" };
    case 3: return { label: "Settled", icon: "verified", tone: "positive" };
    case 4: return { label: "Refunded", icon: "clock", tone: "neutral" };
    case 5: return { label: "Cancelled — never funded", icon: "clock", tone: "neutral" };
    default: return { label: "Awaiting funding", icon: "clock", tone: "warning" };
  }
}

function formatCountdown(sec: bigint): string {
  const s = Number(sec < 0n ? 0n : sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

/// Shop surface (UI §5). Money state comes from on-chain events — no optimistic updates.
export default function DealsSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [seller, setSeller] = useState("");
  const [amountNaira, setAmountNaira] = useState("");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  const [showCommission, setShowCommission] = useState(false);
  const [promoter, setPromoter] = useState("");
  const [commissionBps, setCommissionBps] = useState("500");

  const [agreementId, setAgreementId] = useState<Hex | null>(null);
  const [agreement, setAgreement] = useState<AgreementState | null>(null);
  const [unfundedTtl, setUnfundedTtl] = useState<bigint>(30n * 86400n);

  const [releaseOpen, setReleaseOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // Tick once per second while a countdown is relevant (auto-release or unfunded TTL).
  useEffect(() => {
    if (!agreement) return;
    const active = agreement.autoReleaseAt > 0n || agreement.status === 0;
    if (!active) return;
    const t = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, [agreement]);

  const parsed = useMemo(() => {
    const sellerAddr = parseAddress(seller);
    const amount = parseNairaKobo(amountNaira);
    const fee = parseWholeNumber(feeBps, { min: 0, max: 9999 });
    const days = parseWholeNumber(windowDays, { min: 1, max: 365 });
    const commission = parseWholeNumber(commissionBps, { min: 0, max: 9999 });
    return { sellerAddr, amount, fee, days, commission };
  }, [seller, amountNaira, feeBps, windowDays, commissionBps]);

  const formError = !isConnected
    ? "Connect a wallet to create a deal."
    : !parsed.sellerAddr
      ? "Enter a valid seller wallet address."
      : account && parsed.sellerAddr.toLowerCase() === account.toLowerCase()
        ? "Seller cannot be your own connected address."
        : !parsed.amount
          ? "Enter an amount in Naira (e.g. 5000 or 2500.50)."
          : parsed.fee === null
            ? "Fee must be 0–9999 bps (100 = 1%)."
            : parsed.days === null
              ? "Dispute window must be 1–365 days."
              : showCommission && !promoter.trim()
                ? "Enter the promoter handle for the commission."
                : showCommission && parsed.commission === null
                  ? "Commission must be 0–9999 bps."
                  : null;

  function requireReady(): boolean {
    if (!ready) {
      setError("Connect a wallet first.");
      toast.error("Connect a wallet first.");
      return false;
    }
    return true;
  }

  async function createAgreement() {
    if (!requireReady() || !account) return;
    if (formError || !parsed.sellerAddr || !parsed.amount || parsed.fee === null || parsed.days === null) {
      setError(formError ?? "Check the deal terms.");
      toast.error(formError ?? "Check the deal terms.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const milestone = {
        amount: parsed.amount,
        dueDateHash: EMPTY_BYTES32,
        proofHash: EMPTY_BYTES32,
        released: false,
      };
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account: account as Address,
        args: [account as Address, parsed.sellerAddr, [milestone], parsed.fee, parsed.days * 86400n, EMPTY_BYTES32],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (decoded.eventName === "Created") {
            created = (decoded.args as unknown as { agreementId: Hex }).agreementId;
            break;
          }
        } catch {
          /* not the Created log */
        }
      }
      if (created) {
        setAgreementId(created);
        await loadAgreement(created);
        toast.success("Agreement created on-chain", {
          description: "No money has moved yet — fund the escrow milestone to begin.",
        });
      } else {
        toast.success("Transaction confirmed");
      }
    } catch (e) {
      const msg = errorText(e, "createAgreement failed");
      setError(msg);
      toast.error("Create agreement failed", { description: msg });
    } finally {
      setBusy(false);
    }
  }

  async function loadAgreement(id: Hex) {
    if (!publicClient) return;
    try {
      const [a, ttl] = await Promise.all([
        publicClient.readContract({
          address: CONTRACTS.escrow,
          abi: escrowAbi,
          functionName: "getAgreement",
          args: [id],
        }) as unknown as AgreementState,
        publicClient
          .readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "unfundedTtl" })
          .catch(() => 30n * 86400n) as Promise<bigint>,
      ]);
      setAgreement({
        buyer: a.buyer,
        seller: a.seller,
        status: a.status,
        fundedAmount: a.fundedAmount,
        fee: a.fee,
        releasedAmount: a.releasedAmount,
        totalMilestone: a.totalMilestone,
        autoReleaseAt: a.autoReleaseAt,
        createdAt: a.createdAt,
      });
      setUnfundedTtl(ttl);
    } catch (e) {
      const msg = errorText(e, "read failed");
      setError(msg);
      toast.error("Could not load agreement", { description: msg });
    }
  }

  async function sendAndReload(
    fn: string,
    args: unknown[],
    success: string,
    failure: string,
  ) {
    if (!requireReady() || !agreementId) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: fn,
        account: account as Address,
        args: [agreementId, ...args] as never[],
      });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadAgreement(agreementId);
      toast.success(success);
    } catch (e) {
      const msg = errorText(e, failure);
      setError(msg);
      toast.error(failure, { description: msg });
    } finally {
      setBusy(false);
    }
  }

  function requestApprove() {
    if (!agreement || !agreementId) return;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(RELEASE_WARNING_KEY) === "1";
    } catch {
      /* private mode */
    }
    if (dismissed) void approveMilestone();
    else setReleaseOpen(true);
  }

  async function approveMilestone() {
    await sendAndReload("approveMilestone", [0n, "0x"], "Milestone release confirmed", "Approve failed");
  }

  async function cancelUnfunded() {
    await sendAndReload("cancelUnfunded", [], "Unfunded agreement cancelled", "Cancel failed");
    setCancelOpen(false);
  }

  const meta = agreement ? statusMeta(agreement.status) : null;
  const releaseAmount = agreement ? agreement.totalMilestone - agreement.releasedAmount : 0n;
  const heldAmount = agreement ? agreement.fee : 0n;

  const isBuyer = Boolean(account && agreement && account.toLowerCase() === agreement.buyer.toLowerCase());
  const isParty = Boolean(
    account &&
      agreement &&
      (account.toLowerCase() === agreement.buyer.toLowerCase() ||
        account.toLowerCase() === agreement.seller.toLowerCase()),
  );
  const unfundedEligible =
    agreement ? agreement.status === 0 && unfundedTtl > 0n && BigInt(nowSec) >= agreement.createdAt + unfundedTtl : false;
  const unfundedRemaining = agreement
    ? agreement.createdAt + unfundedTtl - BigInt(nowSec)
    : 0n;
  const autoReleaseDue = agreement ? agreement.autoReleaseAt > 0n && BigInt(nowSec) < agreement.autoReleaseAt : false;
  const autoReleaseReady = agreement
    ? agreement.autoReleaseAt > 0n && BigInt(nowSec) >= agreement.autoReleaseAt && agreement.status === 1
    : false;

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader title="Create a deal" />
        <p className="mt-1 text-sm text-ink-2">
          Describe a deal in plain language, or fill the terms below. Creating an agreement
          never moves money — funding is a separate on-chain step.
        </p>
        <div className="mt-4">
          <ChatDeal />
        </div>
      </Card>

      <AgentConnect />

      {error && (
        <p role="alert" className="rounded-xl border border-negative/30 bg-negative/5 px-3.5 py-2.5 text-sm text-negative">
          {error}
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="New deal" subtitle="One milestone, exact kobo amounts" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Seller address" hint="0x…">
            <Input
              aria-label="Seller address"
              value={seller}
              onChange={(e) => setSeller(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
          <Field label="Amount (NGN)" hint="kobo-exact">
            <Input
              aria-label="Amount (NGN)"
              value={amountNaira}
              onChange={(e) => setAmountNaira(e.target.value)}
              inputMode="decimal"
              placeholder="5000.00"
            />
          </Field>
          <Field label="Fee (bps)" hint="100 = 1%">
            <Input
              aria-label="Fee (bps)"
              value={feeBps}
              onChange={(e) => setFeeBps(e.target.value)}
              inputMode="numeric"
            />
          </Field>
          <Field label="Dispute window (days)">
            <Input
              aria-label="Dispute window (days)"
              value={windowDays}
              onChange={(e) => setWindowDays(e.target.value)}
              inputMode="numeric"
            />
          </Field>
        </div>

        <div className="mt-4">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input
              type="checkbox"
              checked={showCommission}
              onChange={(e) => setShowCommission(e.target.checked)}
              className="h-4 w-4 rounded border-line text-accent"
            />
            Add a commission
          </label>
          {showCommission && (
            <div className="mt-3 space-y-3 rounded-xl border border-line bg-surface-2/45 p-3.5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Promoter handle">
                  <Input value={promoter} onChange={(e) => setPromoter(e.target.value)} placeholder="@promoter" />
                </Field>
                <Field label="Commission (bps, 500 = 5%)">
                  <Input value={commissionBps} onChange={(e) => setCommissionBps(e.target.value)} inputMode="numeric" />
                </Field>
              </div>
              {parsed.amount && parsed.commission !== null && (
                <CommissionPanel
                  amount={parsed.amount}
                  promoterHandle={promoter.trim().replace(/^@/, "") || "promoter"}
                  bps={Number(parsed.commission)}
                />
              )}
              <p className="text-xs text-ink-2">
                Preview — the AI writes the commission into the DealSheet at creation; the
                attribution code is locked at deal creation.
              </p>
            </div>
          )}
        </div>

        {formError && (isConnected || seller || amountNaira) && (
          <p className="mt-3 text-xs text-ink-2">{formError}</p>
        )}
        <Button variant="brand" onClick={createAgreement} disabled={busy || !isConnected} className="mt-4">
          {busy ? "Signing…" : "Create agreement"}
        </Button>
      </Card>

      <InvitePanel />

      {agreementId && agreement && meta && (
        <Card className="p-5">
          <CardHeader
            title="Deal room"
            action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <p className="break-all font-mono text-xs text-ink-2">{agreementId}</p>
            <Link
              href={`/deal/${agreementId}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
            >
              Open deal timeline <ArrowRight size={13} />
            </Link>
          </div>

          <div className="mt-4">
            <MoneyState
              phase={phaseOfStatus(agreement.status, agreement.releasedAmount)}
              fundedAmount={agreement.fundedAmount}
              releasedAmount={agreement.releasedAmount}
            />
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-ink-2">Funded</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(agreement.fundedAmount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Fee (held)</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(agreement.fee)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Released</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(agreement.releasedAmount)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Status</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">
                {STATUS_NAMES[agreement.status] ?? agreement.status}
              </dd>
            </div>
          </dl>

          {autoReleaseDue && (
            <p className="mt-3 flex items-center gap-1.5 text-sm text-warning">
              <Timer size={15} />
              Auto-releases in {formatCountdown(agreement.autoReleaseAt - BigInt(nowSec))}
            </p>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            {agreement.status === 1 && (
              <Button
                variant="positive"
                size="sm"
                onClick={requestApprove}
                disabled={busy || !isBuyer}
                title={!isBuyer ? "Only the buyer or a policy-bound agent can approve" : undefined}
              >
                <CheckCircle size={16} /> Approve milestone
              </Button>
            )}
            {autoReleaseReady && (
              <Button
                variant="positive"
                size="sm"
                onClick={() => sendAndReload("autoReleaseAfterWindow", [0n], "Auto-release confirmed", "Auto-release failed")}
                disabled={busy}
              >
                <Timer size={16} /> Release now
              </Button>
            )}
            {agreement.status === 1 && (
              <Button
                variant="danger"
                size="sm"
                onClick={() => sendAndReload("raiseDispute", [], "Dispute raised", "Dispute failed")}
                disabled={busy || !isParty}
                title={!isParty ? "Only a party to this deal can raise a dispute" : undefined}
              >
                <Warning size={16} /> Raise dispute
              </Button>
            )}
            {agreement.status === 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setCancelOpen(true)}
                disabled={busy || !isParty}
                title={!isParty ? "Only a party to this deal can cancel" : undefined}
              >
                <NotePencil size={15} /> Cancel unfunded deal
              </Button>
            )}
            {agreement.status === 1 && (
              <span className="inline-flex items-center gap-1.5 self-center text-xs text-ink-2">
                <ShieldCheck size={14} /> Funded escrow cannot be cancelled unilaterally — raise a dispute.
              </span>
            )}
          </div>
          {agreement.status === 0 && (
            <p className="mt-2 text-xs text-ink-2">
              {unfundedTtl === 0n
                ? "Unfunded expiry is disabled by admin."
                : unfundedEligible
                  ? "The unfunded expiry window has passed — either party can sweep this agreement at no cost."
                  : `No money has moved. Either party can cancel after the ${Number(unfundedTtl / 86400n)}-day unfunded window (${formatCountdown(unfundedRemaining)} remaining).`}
            </p>
          )}
          {agreement.status === 1 && !isBuyer && (
            <p className="mt-2 text-xs text-ink-2">
              Connected as seller or observer — only the buyer (or a policy-bound agent) can approve
              the release.
            </p>
          )}
          {account && (isBuyer || account.toLowerCase() === agreement.seller.toLowerCase()) && (
            <p className="mt-2 text-xs text-positive">
              You are {isBuyer ? "the buyer" : "the seller"} on this agreement.
            </p>
          )}
        </Card>
      )}

      <Card className="p-5">
        <CardHeader title="Guardian" />
        <div className="mt-3 flex items-start gap-3">
          <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-ink-2">
            <CheckCircle size={18} />
          </span>
          <div className="text-sm">
            <p className="font-medium">Review runs at funding</p>
            <p className="mt-1 leading-relaxed text-ink-2">
              When this deal is funded, the guardian checks both parties, that milestones
              sum to the amount, and the dispute window — and recommends{" "}
              <span className="font-medium text-ink">proceed</span>,{" "}
              <span className="font-medium text-warning">review</span>, or{" "}
              <span className="font-medium text-negative">block</span>. A{" "}
              <span className="font-medium text-negative">block</span> cannot be clicked
              through.
            </p>
          </div>
        </div>
      </Card>

      <ReleaseWarningModal
        open={releaseOpen}
        onClose={() => setReleaseOpen(false)}
        onConfirm={() => {
          setReleaseOpen(false);
          void approveMilestone();
        }}
        releaseAmount={releaseAmount}
        heldAmount={heldAmount}
        holdDays={7}
      />

      <CancellationSheet
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        returned={0n}
        fee={0n}
        compensation={0n}
        reputation="Unfunded agreement cancelled — no funds moved"
        onConfirm={cancelUnfunded}
        confirmDisabled={busy}
        note={
          unfundedEligible
            ? "cancelUnfunded only sweeps an agreement that was never funded. No money moves."
            : unfundedTtl === 0n
              ? "Unfunded expiry is disabled by admin, so cancelUnfunded would revert."
              : `The unfunded expiry window has not passed yet (${formatCountdown(unfundedRemaining)} remaining). Confirming now will revert on-chain — no funds move.`
        }
      />
    </div>
  );
}
