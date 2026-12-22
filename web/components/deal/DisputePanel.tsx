"use client";

import { Gavel, Warning, CheckCircle, XCircle, Clock } from "@phosphor-icons/react";
import { formatNaira } from "@/lib/money-format";
import { Card, CardHeader } from "@/components/ui/Card";
import { StatusPill } from "@/components/ui/StatusPill";

/// Dispute state, read from the chain. All money is integer kobo as decimal strings.
export type DisputeState = {
  /// Main dispute (FUNDED → DISPUTED): status === 2 means a dispute is open.
  mainDisputeOpen: boolean;
  /// Post-completion dispute (SETTLED → postDisputed): the holdback is frozen.
  postDisputeOpen: boolean;
  /// Who raised the post-completion dispute (lowercased), or null.
  postDisputeRaiser: string | null;
  /// Whether the deal resolved in the buyer's favour (REFUNDED) — only when resolved.
  buyerWins: boolean | null;
  /// Post-completion ruling: 0 = uphold (holdback clawed back), 1 = malicious (raiser
  /// sanctioned), 2 = inconclusive (holdback to seller). Null when not resolved.
  postRuling: 0 | 1 | 2 | null;
  /// Whether the holdback was forfeited (upheld ruling).
  holdbackForfeited: boolean;
  /// Whether the raiser was sanctioned (malicious ruling).
  raiserSanctioned: boolean;
  /// The dispute bond / fee amounts (kobo decimal strings).
  disputeBondKobo: string;
  postDisputeFeeKobo: string;
  paidDisputeFeeKobo: string;
  holdbackKobo: string;
};

/// DisputePanel — dispute resolution display (BuyChat 3.0 plan P2 §7).
///
/// Disputes are on-chain: raising one mints a UMA assertion (the claim), and the
/// oracle resolves it — no admin discretion. This panel shows the dispute state,
/// the bond at stake, and the resolution. Filing happens from the deal page's
/// action buttons; this panel is the read-only record + resolution display.
///
/// Status is never colour-only: every state has an icon and a text label.
export function DisputePanel({
  state,
  role,
}: {
  state: DisputeState;
  role: "buyer" | "seller" | "other";
}) {
  const {
    mainDisputeOpen,
    postDisputeOpen,
    postDisputeRaiser,
    buyerWins,
    postRuling,
    holdbackForfeited,
    raiserSanctioned,
    disputeBondKobo,
    postDisputeFeeKobo,
    paidDisputeFeeKobo,
    holdbackKobo,
  } = state;

  // No dispute at all — the deal is clean.
  if (!mainDisputeOpen && !postDisputeOpen && buyerWins === null && postRuling === null) {
    return (
      <Card className="p-5">
        <CardHeader title="Dispute" />
        <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-2">
          <CheckCircle size={15} className="text-positive" /> No dispute — this deal is clean.
        </p>
      </Card>
    );
  }

  // Main dispute open (FUNDED → DISPUTED).
  if (mainDisputeOpen) {
    return (
      <Card className="p-5">
        <CardHeader title="Dispute" />
        <div className="mt-3 space-y-3">
          <StatusPill icon="warning" tone="negative">
            Dispute open
          </StatusPill>
          <p className="text-sm text-ink-2">
            Funds are frozen. A UMA assertion has been posted — the oracle decides the
            winner, not an admin. The assertion is the claim on-chain; supporting
            evidence is shared out-of-band between the parties.
          </p>
          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3">
            <div>
              <dt className="text-xs text-ink-2">Assertion bond</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-sm">{formatNaira(BigInt(disputeBondKobo))}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">At stake</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-sm">{formatNaira(BigInt(holdbackKobo))}</dd>
            </div>
          </dl>
          <p className="flex items-start gap-1.5 text-xs text-ink-2">
            <Clock size={14} className="mt-0.5 shrink-0" />
            Resolution arrives when the oracle rules. You will be notified.
          </p>
        </div>
      </Card>
    );
  }

  // Post-completion dispute open (SETTLED → postDisputed).
  if (postDisputeOpen) {
    const raiserIsYou =
      role !== "other" && postDisputeRaiser != null && role === "buyer";
    return (
      <Card className="p-5">
        <CardHeader title="Dispute" />
        <div className="mt-3 space-y-3">
          <StatusPill icon="warning" tone="warning">
            Post-completion dispute
          </StatusPill>
          <p className="text-sm text-ink-2">
            The holdback is frozen while this dispute resolves. Either party may raise a
            post-completion dispute within the window; the oracle rules on it.
          </p>
          {postDisputeRaiser && (
            <p className="text-xs text-ink-2">
              Raised by {raiserIsYou ? "you" : "the other party"}:{" "}
              <span className="font-mono">{postDisputeRaiser.slice(0, 10)}…</span>
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3">
            <div>
              <dt className="text-xs text-ink-2">Dispute bond</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-sm">{formatNaira(BigInt(paidDisputeFeeKobo || postDisputeFeeKobo))}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Holdback frozen</dt>
              <dd className="mt-0.5 font-mono tabular-nums text-sm">{formatNaira(BigInt(holdbackKobo))}</dd>
            </div>
          </dl>
        </div>
      </Card>
    );
  }

  // Resolved — main dispute.
  if (buyerWins !== null) {
    const won = role === "buyer" ? buyerWins : !buyerWins;
    return (
      <Card className="p-5">
        <CardHeader title="Dispute" />
        <div className="mt-3 space-y-3">
          <StatusPill icon={won ? "verified" : "warning"} tone={won ? "positive" : "negative"}>
            {won ? "Dispute won" : "Dispute lost"}
          </StatusPill>
          <p className="flex items-center gap-1.5 text-sm">
            {won ? (
              <CheckCircle size={16} className="text-positive" />
            ) : (
              <XCircle size={16} className="text-negative" />
            )}
            {buyerWins
              ? "The oracle ruled in the buyer's favour — funds refunded."
              : "The oracle ruled in the seller's favour — funds released."}
          </p>
        </div>
      </Card>
    );
  }

  // Resolved — post-completion dispute.
  if (postRuling !== null) {
    const rulingLabel =
      postRuling === 0
        ? "Upheld — holdback clawed back"
        : postRuling === 1
          ? "Malicious — raiser sanctioned, holdback to seller"
          : "Inconclusive — holdback to seller";
    return (
      <Card className="p-5">
        <CardHeader title="Dispute" />
        <div className="mt-3 space-y-3">
          <StatusPill icon="verified" tone="positive">
            Post-completion dispute resolved
          </StatusPill>
          <p className="flex items-center gap-1.5 text-sm">
            <Gavel size={16} /> {rulingLabel}
          </p>
          {raiserSanctioned && (
            <p className="flex items-start gap-1.5 text-xs text-negative">
              <Warning size={14} className="mt-0.5 shrink-0" />
              The raiser was sanctioned for a malicious dispute.
            </p>
          )}
          {holdbackForfeited && (
            <p className="text-xs text-ink-2">
              The holdback was clawed back — it is not paid to the seller.
            </p>
          )}
        </div>
      </Card>
    );
  }

  return null;
}
