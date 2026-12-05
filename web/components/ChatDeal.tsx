"use client";

import { useMemo, useState } from "react";
import { parseDeal } from "@/lib/deal-parser";

/// OpenShop Chat tab — natural-language deal description parsed into a structured
/// agreement (build plan §4.28). The parser is the deterministic core; the full LLM agent
/// calls the same `parseDeal` as its commit step.
export default function ChatDeal() {
  const [text, setText] = useState("");
  const deal = useMemo(() => (text.trim() ? parseDeal(text) : null), [text]);

  return (
    <div className="rounded-lg border border-line bg-surface-2 p-4">
      <h3 className="text-sm font-medium text-ink">Chat → deal</h3>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='e.g. "I need @kemi to design a logo for @tunde for ₦50,000, split 50/50"'
        className="mt-2 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-2 focus:border-accent focus:outline-none"
        rows={2}
      />
      {deal && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <dt className="text-ink-2">Buyer</dt>
          <dd className="font-mono">{deal.buyerHandle ? `@${deal.buyerHandle}` : "—"}</dd>
          <dt className="text-ink-2">Seller</dt>
          <dd className="font-mono">{deal.sellerHandle ? `@${deal.sellerHandle}` : "—"}</dd>
          <dt className="text-ink-2">Amount</dt>
          <dd className="font-mono tabular-nums">
            {deal.amountKobo != null ? `₦${deal.amountKobo / 100}` : "—"}
          </dd>
          <dt className="text-ink-2">Milestones</dt>
          <dd className="font-mono tabular-nums">
            {deal.milestones.map((m) => `₦${m / 100}`).join(" → ") || "—"}
          </dd>
          <dt className="text-ink-2">Fee</dt>
          <dd className="font-mono tabular-nums">{deal.feeBps / 100}%</dd>
        </dl>
      )}
    </div>
  );
}
