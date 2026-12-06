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
        return "border-line bg-gradient-to-r from-accent/40 to-transparent";
      case "paid":
        return "border-positive bg-positive/10";
      case "paused":
        return "border-dashed border-line bg-surface";
      default:
        return "border-line bg-surface";
    }
  })();

  return (
    <div className={`rounded-xl border ${box} p-3`}>
      <div className="flex items-center justify-between gap-2">
        {state === "open" && <span className="text-xs text-ink-2">Open</span>}
        {state === "partial" && (
          <span className="text-xs font-medium text-ink">
            {formatNaira(amount ?? 0n)} / {formatNaira(target ?? 0n)}
          </span>
        )}
        {state === "paid" && (
          <span className="flex items-center gap-1 text-xs font-medium text-positive">
            <Check size={13} weight="bold" /> Paid
          </span>
        )}
        {state === "gifted" && (
          <span className="flex items-center gap-1 text-xs font-medium text-ink">
            <Gift size={13} /> Gifted by {origin ? `@${origin}` : "a friend"}
          </span>
        )}
        {state === "food_only" && (
          <span className="flex items-center gap-1 text-xs font-medium text-ink-2">
            <Lock size={13} /> Food-only
          </span>
        )}
        {state === "paused" && (
          <span className="flex items-center gap-1 text-xs font-medium text-ink-2">
            <Pause size={13} /> Paused — no debt
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
