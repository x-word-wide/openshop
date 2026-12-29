import { Check, Gift, Lock, Pause } from "@phosphor-icons/react";
import { formatNaira, type Kobo } from "@/lib/money-format";

export type MarketCardState = "open" | "partial" | "paid" | "gifted" | "food_only" | "paused";

/// MarketCardBox (UI §4.5): a FoodBarn market card. State is never colour-only — each
/// state has a distinct fill + icon + label. Card state comes from the FoodBarnVault once
/// its card registry is indexed; this component renders the design.
export function MarketCardBox({
  state,
  amount,
  target,
  origin,
  children,
}: {
  state: MarketCardState;
  amount?: Kobo;
  target?: Kobo;
  origin?: string;
  children?: React.ReactNode;
}) {
  const box = (() => {
    switch (state) {
      case "partial":
        return "border-gold/35 bg-gradient-to-br from-gold/15 via-surface to-accent/10";
      case "paid":
        return "border-positive/30 bg-gradient-to-br from-positive/10 to-surface";
      case "paused":
        return "border-dashed border-line bg-surface/70";
      case "food_only":
        return "border-accent/25 bg-gradient-to-br from-accent/8 to-surface";
      default:
        return "border-line bg-surface/80";
    }
  })();

  const pct = (() => {
    if (state !== "partial" || !target) return null;
    const t = BigInt(target);
    if (t <= 0n) return null;
    const p = (BigInt(amount ?? 0n) * 100n) / t;
    return p > 100n ? 100 : Number(p);
  })();

  return (
    <div className={`relative overflow-hidden rounded-2xl border p-3.5 shadow-[var(--shadow-card)] ${box}`}>
      <div className="flex items-center justify-between gap-2">
        {state === "open" && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-ink-2">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" /> Open
          </span>
        )}
        {state === "partial" && (
          <span className="text-[11px] font-semibold text-ink">
            {formatNaira(amount ?? 0n)}{" "}
            <span className="font-normal text-ink-2">/ {formatNaira(target ?? 0n)}</span>
          </span>
        )}
        {state === "paid" && (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-positive">
            <Check size={13} weight="bold" /> Paid
          </span>
        )}
        {state === "gifted" && (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-ink">
            <Gift size={13} /> Gifted by {origin ? `@${origin}` : "a friend"}
          </span>
        )}
        {state === "food_only" && (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-2">
            <Lock size={13} /> Food-only
          </span>
        )}
        {state === "paused" && (
          <span className="flex items-center gap-1 text-[11px] font-semibold text-ink-2">
            <Pause size={13} /> Paused — no debt
          </span>
        )}
      </div>
      {pct !== null && (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-accent to-gold"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {children}
    </div>
  );
}
