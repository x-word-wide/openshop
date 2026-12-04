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
    <div className="rounded border border-zinc-700 bg-zinc-900 p-4">
      <h3 className="text-sm font-semibold text-zinc-200">Chat → deal</h3>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='e.g. "I need @kemi to design a logo for @tunde for ₦50,000, split 50/50"'
        className="mt-2 w-full rounded bg-zinc-800 p-2 text-sm text-zinc-100"
        rows={2}
      />
      {deal && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-zinc-300">
          <dt className="text-zinc-500">Buyer</dt>
          <dd>{deal.buyerHandle ? `@${deal.buyerHandle}` : "—"}</dd>
          <dt className="text-zinc-500">Seller</dt>
          <dd>{deal.sellerHandle ? `@${deal.sellerHandle}` : "—"}</dd>
          <dt className="text-zinc-500">Amount</dt>
          <dd>{deal.amountKobo != null ? `₦${deal.amountKobo / 100}` : "—"}</dd>
          <dt className="text-zinc-500">Milestones</dt>
          <dd>{deal.milestones.map((m) => `₦${m / 100}`).join(" → ") || "—"}</dd>
          <dt className="text-zinc-500">Fee</dt>
          <dd>{deal.feeBps / 100}%</dd>
        </dl>
      )}
    </div>
  );
}
