"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Sparkle, ArrowRight } from "@phosphor-icons/react";
import { parseDeal } from "@/lib/deal-parser";
import { formatNaira } from "@/lib/money-format";
import { Textarea } from "@/components/ui/Input";

/// OpenShop Chat tab — natural-language deal description parsed into a structured
/// agreement (build plan §4.28). The parser is the deterministic core; it only prepares
/// terms for review — nothing is created or funded until the user signs on-chain.
export default function ChatDeal() {
  const [text, setText] = useState("");
  const deal = useMemo(() => (text.trim() ? parseDeal(text) : null), [text]);

  const amountKobo = deal?.amountKobo != null ? BigInt(Math.round(deal.amountKobo)) : null;
  const milestones = deal?.milestones?.map((m) => BigInt(Math.round(m))) ?? [];

  return (
    <div className="rounded-2xl border border-line bg-gradient-to-br from-surface-2/70 via-surface to-gold/8 p-4">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent/10 text-accent">
          <Sparkle size={16} weight="duotone" />
        </span>
        <div>
          <p className="text-sm font-semibold tracking-tight text-ink">Describe it in plain words</p>
          <p className="text-[11px] text-ink-2">Deterministic parser — preview terms before creating anything.</p>
        </div>
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder='e.g. "I need @kemi to design a logo for @tunde for ₦50,000, split 50/50"'
        className="mt-3 font-sans"
        rows={2}
        aria-label="Describe your deal"
      />
      {deal && (
        <div className="mt-3 rounded-xl border border-line bg-surface/85 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">
              Parsed terms
            </p>
            <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[10px] font-medium text-ink-2">
              preview only
            </span>
          </div>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
            <dt className="text-ink-2">Buyer</dt>
            <dd className="font-mono text-ink">{deal.buyerHandle ? `@${deal.buyerHandle}` : "—"}</dd>
            <dt className="text-ink-2">Seller</dt>
            <dd className="font-mono text-ink">{deal.sellerHandle ? `@${deal.sellerHandle}` : "—"}</dd>
            <dt className="text-ink-2">Amount</dt>
            <dd className="font-mono tabular-nums text-ink">
              {amountKobo != null ? formatNaira(amountKobo) : "—"}
            </dd>
            <dt className="text-ink-2">Milestones</dt>
            <dd className="font-mono tabular-nums text-ink">
              {milestones.length ? milestones.map((m) => formatNaira(m)).join(" → ") : "—"}
            </dd>
            <dt className="text-ink-2">Fee</dt>
            <dd className="font-mono tabular-nums text-ink">
              {typeof deal.feeBps === "number" ? `${deal.feeBps / 100}%` : "—"}
            </dd>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (amountKobo != null) {
                  // Hand off to the manual terms form below when an amount was parsed.
                  const input = document.querySelector<HTMLInputElement>(
                    'input[aria-label="Amount (NGN)"]',
                  );
                  if (input) {
                    const setter = Object.getOwnPropertyDescriptor(
                      window.HTMLInputElement.prototype,
                      "value",
                    )?.set;
                    setter?.call(input, (Number(amountKobo) / 100).toString());
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                    const sellerInput = document.querySelector<HTMLInputElement>(
                      'input[aria-label="Seller address"]',
                    );
                    sellerInput?.focus();
                  }
                  toast("Amount copied into the deal form", {
                    description: "Enter the seller's address to continue.",
                  });
                } else {
                  toast.error("Add an amount (e.g. ₦50,000) so the parser can extract it.");
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/30"
            >
              Use amount <ArrowRight size={13} />
            </button>
            <Link
              href="/deal/new"
              className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              Full deal builder <ArrowRight size={12} />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
