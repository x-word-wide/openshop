"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Robot, ArrowSquareOut } from "@phosphor-icons/react";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/Card";

/// Built-in OpenCode agent card. OpenCode is embedded in-process by the host
/// (`services/opencode/run.mjs`, Node >= 24): the user downloads nothing and
/// configures no model — the host supplies OPENCODE_MODEL_ID / provider.
/// The agent drafts, validates and *prepares* agreements; the user still
/// signs every money action.
const HOST_COMMAND = `cd <path-to-openshop>
OPENCODE_MODEL_ID=<model> OPENCODE_PROVIDER_ID=<provider> \\
  node services/opencode/run.mjs "Draft a deal: @kemi designs a logo for @tunde for ₦50,000, split 50/50"`;

export default function AgentConnect() {
  const [copied, setCopied] = useState(false);

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(HOST_COMMAND);
      setCopied(true);
      toast.success("Host command copied");
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Couldn't copy to the clipboard. Select and copy the command yourself.");
    }
  }

  return (
    <Card className="p-5">
      <CardHeader
        title="Built-in OpenCode agent"
        action={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2/60 px-2.5 py-1 text-[11px] font-medium text-ink-2">
            <Robot size={14} />
            Embedded — no setup
          </span>
        }
      />
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        OpenCode runs inside the host process — no server, no port, no model to download.
        The host sets the model and API keys; the agent drafts, validates and prepares
        agreements in kobo. Confirming gives you a verified sign link. The buyer or
        seller wallet signs. It never holds keys or moves money.
      </p>

      <div className="mt-4 rounded-xl border border-line bg-surface-2/40 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-ink">Run the embedded host</span>
          <button
            type="button"
            onClick={copyCommand}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-2 transition-colors hover:text-ink"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface p-3 text-[11px] leading-relaxed text-ink">
          {HOST_COMMAND}
        </pre>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-ink-2">
        Confirm returns a sign link to{" "}
        <Link href="/deal/new" className="inline-flex items-center gap-0.5 font-mono text-accent hover:underline">
          /deal/new <ArrowSquareOut size={11} />
        </Link>
        ; your wallet signs. Full guide: <span className="font-mono">docs/AGENT.md</span>.
      </p>
    </Card>
  );
}
