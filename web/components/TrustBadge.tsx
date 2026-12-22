"use client";

import { ShieldWarning, ShieldCheck, ChartLineUp } from "@phosphor-icons/react";
import type { TrustResult } from "@/lib/useTrust";
import { trustLabel, formatDepositMultiplier } from "@/lib/useTrust";

/// TrustBadge — off-chain behavioral trust score display (BuyChat 3.0 plan P1 §3).
///
/// Read-only: this never moves money and never replaces the on-chain ReputationStake
/// bond. It shows the four scoring dimensions and the gate outcomes (instant-checkout
/// eligibility, deposit multiplier). Status is never colour-only — every state has an
/// icon and a text label.
///
/// Renders a neutral "no history" state when there is no trust data (service down,
/// address unseen) — the app still renders without the indexer running.
export function TrustBadge({ result, compact = false }: { result: TrustResult | null; compact?: boolean }) {
  if (!result) {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink-2">
        <ShieldWarning size={13} />
        No trust history
      </div>
    );
  }

  const { profile, gates } = result;
  const { label, tone } = trustLabel(profile.overall);

  const toneClass = {
    positive: "border-positive/30 bg-positive/10 text-positive",
    warning: "border-warning/30 bg-warning/10 text-warning",
    negative: "border-negative/30 bg-negative/10 text-negative",
    neutral: "border-line bg-surface-2 text-ink-2",
  }[tone];

  if (compact) {
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClass}`}>
        {tone === "positive" ? <ShieldCheck size={13} weight="bold" /> : <ShieldWarning size={13} weight="bold" />}
        {label} · {profile.overall}
      </span>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClass}`}>
          {tone === "positive" ? <ShieldCheck size={13} weight="bold" /> : <ShieldWarning size={13} weight="bold" />}
          {label}
        </span>
        <span className="font-mono text-sm tabular-nums text-ink-2">{profile.overall}/100</span>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
        <Dimension label="Completion" value={profile.dimensions.completion} />
        <Dimension label="Few disputes" value={profile.dimensions.disputes} />
        <Dimension label="Responsiveness" value={profile.dimensions.responsiveness} />
        <Dimension label="Experience" value={profile.dimensions.volume} />
      </dl>

      <div className="rounded-lg bg-surface-2 px-3 py-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-ink-2">
            <ChartLineUp size={13} /> Instant checkout
          </span>
          <span className={gates.instantCheckout ? "text-positive" : "text-ink-2"}>
            {gates.instantCheckout ? "Eligible" : "Not eligible"}
          </span>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="text-ink-2">Deposit</span>
          <span className="text-ink">{formatDepositMultiplier(gates.depositMultiplierBps)}</span>
        </div>
        <p className="mt-1.5 text-ink-2">{gates.reason}</p>
      </div>

      <p className="text-[11px] text-ink-2">
        {profile.settledDeals} settled · {profile.disputedDeals} disputed · {profile.refundedDeals} lost ·{" "}
        {profile.deals} total ({result.role} side)
      </p>
    </div>
  );
}

function Dimension({ label, value }: { label: string; value: number }) {
  // Bar is never the only signal — the numeric value is always shown.
  const barTone = value >= 60 ? "bg-positive" : value >= 40 ? "bg-warning" : "bg-negative";
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <dt className="text-ink-2">{label}</dt>
        <dd className="font-mono tabular-nums text-ink">{value}</dd>
      </div>
      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-line">
        <div className={`h-full rounded-full ${barTone}`} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}
