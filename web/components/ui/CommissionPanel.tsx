"use client";

import { useState } from "react";
import { CaretDown, Tag } from "@phosphor-icons/react";
import { formatNaira, type Kobo } from "@/lib/money-format";

/// Commissions panel (UI §5.10) — compact by design: the AI writes the plan into the
/// DealSheet, the UI shows one line with an expandable exact split. No commission is shown
/// on cancelled/refunded deals; a reversed payout shows the exact clawback.
export function CommissionPanel({
  amount,
  promoterHandle,
  bps,
  kind = "revenue-share",
  attributionCode,
}: {
  amount: Kobo;
  promoterHandle: string;
  bps: number; // e.g. 500 = 5%
  kind?: "revenue-share" | "referral";
  attributionCode?: string;
}) {
  const [open, setOpen] = useState(false);
  const total = BigInt(amount);
  const commission = (total * BigInt(bps)) / 10000n;
  const remainder = total - commission;

  return (
    <div className="rounded-lg border border-line bg-surface-2 p-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 text-ink">
          <Tag size={14} />
          {bps / 100}% to @{promoterHandle} on completion
        </span>
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1 text-xs text-ink-2 hover:text-ink"
        >
          View revenue split
          <CaretDown size={12} className={open ? "rotate-180" : ""} />
        </button>
      </div>
      {open && (
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-xs">
          <div className="flex justify-between">
            <dt className="text-ink-2">Seller</dt>
            <dd className="font-mono tabular-nums">{formatNaira(remainder)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-2">@{promoterHandle}</dt>
            <dd className="font-mono tabular-nums">{formatNaira(commission)}</dd>
          </div>
          <div className="flex justify-between text-ink-2">
            <dt>{kind === "revenue-share" ? "Revenue share" : "Protocol referral"}</dt>
            <dd className="font-mono tabular-nums">
              {attributionCode ? `code ${attributionCode}` : "locked at deal creation"}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
}
