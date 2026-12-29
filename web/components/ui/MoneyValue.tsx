import type { ReactNode } from "react";
import { formatNaira, type Kobo } from "@/lib/money-format";

type Tone = "neutral" | "positive" | "warning" | "negative";

const toneClass: Record<Tone, string> = {
  neutral: "text-ink-2",
  positive: "text-positive",
  warning: "text-warning",
  negative: "text-negative",
};

/// MoneyValue — mono, exact, always shows the unit; optional secondary line for the
/// rail/chain state (build plan UI §4.1). Amounts come from integer kobo, never floats.
export function MoneyValue({
  kobo,
  sub,
  tone = "neutral",
}: {
  kobo: Kobo;
  sub?: ReactNode;
  tone?: Tone;
}) {
  return (
    <span className="inline-flex flex-col leading-tight">
      <span className="font-mono text-[15px] font-semibold tabular-nums text-ink">
        {formatNaira(kobo)}
      </span>
      {sub != null && (
        <span className={`mt-0.5 text-xs ${toneClass[tone]}`}>{sub}</span>
      )}
    </span>
  );
}
