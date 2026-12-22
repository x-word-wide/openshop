"use client";

import { useMemo, useState } from "react";
import { Copy, Check } from "@phosphor-icons/react";
import { handoverCode } from "@/lib/deal-timeline";
import { qrMatrix } from "@/lib/qr";

/// HandoverCode — short, deterministic code for physical handover (BuyChat 3.0 plan
/// P0 §2). The buyer shows this code; the seller reads it back to confirm they are
/// handing over to the right person. Display-only: the chain remains the source of
/// truth for release — this code never moves money by itself.
///
/// The QR encodes the same code as text (no external QR service — offline-first).
export function HandoverCode({ agreementId }: { agreementId: string }) {
  const code = useMemo(() => handoverCode(agreementId), [agreementId]);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  }

  const qr = useMemo(() => qrMatrix(code), [code]);

  return (
    <div className="flex items-center gap-4">
      <div
        className="grid shrink-0 overflow-hidden rounded-lg border border-line bg-white p-2"
        style={{ gridTemplateColumns: `repeat(${qr.size}, 1fr)`, width: 116, height: 116 }}
        role="img"
        aria-label={`Handover QR code for ${code}`}
      >
        {qr.modules.flat().map((on, i) => (
          <span key={i} className={on ? "bg-black" : "bg-white"} style={{ display: "block", width: "100%", height: "100%" }} />
        ))}
      </div>
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-wide text-ink-2">Handover code</p>
        <p className="mt-1 font-mono text-2xl font-semibold tracking-widest">{code}</p>
        <p className="mt-1 text-xs text-ink-2">
          Show this to the other party at handover. It identifies this deal — it never moves money.
        </p>
        <button
          onClick={copy}
          className="mt-2 inline-flex items-center gap-1.5 text-xs text-accent hover:underline"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
    </div>
  );
}
