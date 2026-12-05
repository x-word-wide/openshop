"use client";

import { useState } from "react";
import { decodeEventLog, type Address, type Hex } from "viem";
import { CheckCircle, Warning } from "@phosphor-icons/react";
import { escrowAbi, CONTRACTS, EMPTY_BYTES32 } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { nairaToKobo } from "@/lib/money-format";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { MoneyValue } from "@/components/ui/MoneyValue";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";
import ChatDeal from "@/components/ChatDeal";

const STATUS_NAMES = ["NONE", "FUNDED", "DISPUTED", "SETTLED", "REFUNDED"] as const;

function statusMeta(status: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (status) {
    case 1: return { label: "Escrow held", icon: "lock", tone: "positive" };
    case 2: return { label: "Disputed", icon: "warning", tone: "negative" };
    case 3: return { label: "Settled", icon: "verified", tone: "positive" };
    case 4: return { label: "Refunded", icon: "clock", tone: "neutral" };
    default: return { label: "Awaiting funding", icon: "clock", tone: "warning" };
  }
}

/// Shop surface (UI §5): create a deal, watch its money state in the Deal Room, and act
/// (approve milestone / raise dispute). The guardian card (§5.4) is shown with the deal.
export default function ShopSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [seller, setSeller] = useState<Address>("0x000000000000000000000000000000000000dEaD");
  const [amountNaira, setAmountNaira] = useState("9900");
  const [feeBps, setFeeBps] = useState("100");
  const [windowDays, setWindowDays] = useState("7");

  const [agreementId, setAgreementId] = useState<Hex | null>(null);
  const [agreement, setAgreement] = useState<{
    status: number;
    fundedAmount: bigint;
    fee: bigint;
    releasedAmount: bigint;
  } | null>(null);

  function requireReady() {
    if (!ready) {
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
      const milestone = { amount, dueDateHash: EMPTY_BYTES32, proofHash: EMPTY_BYTES32, released: false };
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account: account!,
        args: [account!, seller, [milestone], BigInt(feeBps), BigInt(Number(windowDays) * 86400), EMPTY_BYTES32],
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

  const meta = agreement ? statusMeta(agreement.status) : null;

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader title="Create a deal" />
        <p className="mt-1 text-sm text-ink-2">
          Describe a deal in plain language, or fill the terms below.
        </p>
        <div className="mt-4">
          <ChatDeal />
        </div>
      </Card>

      {error && (
        <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          {error}
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="New deal" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Seller address">
            <Input value={seller} onChange={(e) => setSeller(e.target.value as Address)} />
          </Field>
          <Field label="Amount (NGN)">
            <Input value={amountNaira} onChange={(e) => setAmountNaira(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Fee (bps, 100 = 1%)">
            <Input value={feeBps} onChange={(e) => setFeeBps(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Dispute window (days)">
            <Input value={windowDays} onChange={(e) => setWindowDays(e.target.value)} inputMode="numeric" />
          </Field>
        </div>
        <Button onClick={createAgreement} disabled={busy || !isConnected} className="mt-4">
          {busy ? "Signing…" : "Create agreement"}
        </Button>
      </Card>

      {agreementId && agreement && meta && (
        <Card className="p-5">
          <CardHeader
            title="Deal room"
            action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>}
          />
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{agreementId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-ink-2">Funded</dt>
              <dd className="mt-1"><MoneyValue kobo={agreement.fundedAmount} /></dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Fee</dt>
              <dd className="mt-1"><MoneyValue kobo={agreement.fee} /></dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Released</dt>
              <dd className="mt-1"><MoneyValue kobo={agreement.releasedAmount} /></dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Status</dt>
              <dd className="mt-1 font-mono text-sm tabular-nums">
                {STATUS_NAMES[agreement.status] ?? agreement.status}
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="positive" size="sm" onClick={approveMilestone} disabled={busy}>
              <CheckCircle size={16} /> Approve milestone
            </Button>
            <Button variant="danger" size="sm" onClick={raiseDispute} disabled={busy}>
              <Warning size={16} /> Raise dispute
            </Button>
          </div>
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
            <p className="mt-1 text-ink-2">
              When this deal is funded, the guardian checks both parties, that milestones
              sum to the amount, and the dispute window — and recommends
              <span className="font-medium text-ink"> proceed</span>,{" "}
              <span className="font-medium text-warning"> review</span>, or{" "}
              <span className="font-medium text-negative"> block</span>. A{" "}
              <span className="font-medium text-negative">block</span> cannot be clicked
              through.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
