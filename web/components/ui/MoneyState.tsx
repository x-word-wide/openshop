import { Clock, Lock, CheckCircle, Warning } from "@phosphor-icons/react";
import { formatNaira, type Kobo } from "@/lib/money-format";

export type MoneyPhase =
  | "awaiting-funding"
  | "escrow-held"
  | "partial"
  | "disputed"
  | "settled"
  | "refunded"
  | "cancelled";

/// Trust-first money state (UI §5.2): shows the exact amount, where the money sits, and
/// what happens next — never "paid" before the chain says so. Driven purely by on-chain
/// status + amounts (no optimistic money updates).
export function MoneyState({
  phase,
  fundedAmount,
  releasedAmount,
}: {
  phase: MoneyPhase;
  fundedAmount: Kobo;
  releasedAmount: Kobo;
}) {
  const held = BigInt(fundedAmount) - BigInt(releasedAmount);

  const config: Record<
    MoneyPhase,
    { icon: React.ReactNode; headline: string; copy: string; tone: string }
  > = {
    "awaiting-funding": {
      icon: <Clock size={20} />,
      headline: "Awaiting funding",
      copy: `Nothing is paid yet. Transfer ${formatNaira(fundedAmount)} to the Anchor account — the chain credits the escrow only after attestation.`,
      tone: "border-warning/25 bg-warning/10 text-warning",
    },
    "escrow-held": {
      icon: <Lock size={20} />,
      headline: "Escrow held",
      copy: `${formatNaira(fundedAmount)} held. The seller ships after milestone 1; funds move only on your approval.`,
      tone: "border-positive/25 bg-positive/10 text-positive",
    },
    partial: {
      icon: <CheckCircle size={20} />,
      headline: "Partially released",
      copy: `${formatNaira(releasedAmount)} released. ${formatNaira(held)} still held until you confirm delivery.`,
      tone: "border-positive/25 bg-positive/10 text-positive",
    },
    disputed: {
      icon: <Warning size={20} />,
      headline: "Disputed",
      copy: "Funds are frozen while the dispute is resolved. The UMA assertion decides the single winner — no admin discretion.",
      tone: "border-negative/25 bg-negative/10 text-negative",
    },
    settled: {
      icon: <CheckCircle size={20} />,
      headline: "Settled",
      copy: `Deal settled. ${formatNaira(releasedAmount)} paid to the seller; the holdback releases after the post-completion window.`,
      tone: "border-positive/25 bg-positive/10 text-positive",
    },
    refunded: {
      icon: <Clock size={20} />,
      headline: "Refunded",
      copy: `Refunded to the buyer. The escrow is closed and ${formatNaira(fundedAmount)} was returned.`,
      tone: "border-line bg-surface-2/70 text-ink-2",
    },
    cancelled: {
      icon: <Clock size={20} />,
      headline: "Cancelled — never funded",
      copy: "No money moved. The unfunded agreement expired; both parties are released from it.",
      tone: "border-line bg-surface-2/70 text-ink-2",
    },
  };

  const c = config[phase];

  return (
    <div className={`flex items-start gap-3 rounded-2xl border p-4 ${c.tone}`}>
      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-current/10">
        {c.icon}
      </span>
      <div>
        <p className="text-sm font-semibold">{c.headline}</p>
        <p className="mt-1 text-sm leading-relaxed opacity-90">{c.copy}</p>
      </div>
    </div>
  );
}

/// Map an on-chain EscrowVault `Status` + released amount to a MoneyPhase.
export function phaseOfStatus(status: number, releasedAmount: bigint): MoneyPhase {
  switch (status) {
    case 1:
      return releasedAmount > 0n ? "partial" : "escrow-held";
    case 2:
      return "disputed";
    case 3:
      return "settled";
    case 4:
      return "refunded";
    case 5:
      return "cancelled";
    default:
      return "awaiting-funding";
  }
}
