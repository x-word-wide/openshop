import { ShieldCheck, Lock, ChartLineUp, GlobeHemisphereWest } from "@phosphor-icons/react";
import { formatNaira, type Kobo } from "@/lib/money-format";
import type { KYC_TIER, Ticker } from "@/lib/catalog";

const KYC_LABEL: Record<KYC_TIER, string> = {
  none: "No KYC",
  tier1: "KYC Tier 1",
  tier2: "KYC Tier 2",
  tier3: "KYC Tier 3",
};

function pct(bps: number): string {
  const sign = bps > 0 ? "+" : bps < 0 ? "-" : "";
  const whole = Math.floor(Math.abs(bps) / 100);
  const frac = Math.abs(bps) % 100;
  return `${sign}${whole}${frac ? `.${String(frac).padStart(2, "0")}` : ""}%`;
}

/// TrustPanel (build plan §4.3): KYC tier, country badge, settled escrow count, upheld
/// disputes, active bonds and the Stake ticker with exact price. No invented ratings.
/// Status is never colour-only — every item has an icon or a text label.
export function TrustPanel({
  handle,
  kycTier,
  countryCode,
  settledEscrows,
  upheldDisputes,
  bondKobo,
  ticker,
  className = "",
}: {
  handle: string;
  kycTier: KYC_TIER;
  countryCode: string;
  settledEscrows: number;
  upheldDisputes: number;
  bondKobo: Kobo;
  ticker: Ticker;
  className?: string;
}) {
  const verified = kycTier !== "none";
  const tickerUp = ticker.changeBps >= 0;

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1 text-xs font-medium ${
            verified ? "text-positive" : "text-ink-2"
          }`}
        >
          <ShieldCheck size={14} weight={verified ? "fill" : "regular"} />
          {KYC_LABEL[kycTier]}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] font-medium text-ink-2">
          <GlobeHemisphereWest size={12} />
          {countryCode}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <div className="flex justify-between gap-2">
          <dt className="text-ink-2">Settled</dt>
          <dd className="font-mono tabular-nums text-ink">{settledEscrows}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-ink-2">Upheld disputes</dt>
          <dd
            className={`font-mono tabular-nums ${
              upheldDisputes > 0 ? "text-negative" : "text-ink"
            }`}
          >
            {upheldDisputes}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="inline-flex items-center gap-1 text-ink-2">
            <Lock size={12} /> Bonds
          </dt>
          <dd className="font-mono tabular-nums text-ink">{formatNaira(bondKobo)}</dd>
        </div>
      </dl>

      <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs">
        <span className="inline-flex items-center gap-1 text-ink-2">
          <ChartLineUp size={13} /> Ticker @{handle}
        </span>
        <span className="font-mono tabular-nums text-ink">
          {formatNaira(ticker.priceKobo)}
          <span
            className={`ml-1 ${tickerUp ? "text-positive" : "text-negative"}`}
          >
            {pct(ticker.changeBps)}
          </span>
        </span>
      </div>
    </div>
  );
}
