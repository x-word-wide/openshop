"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Check, Copy, Robot, ArrowSquareOut } from "@phosphor-icons/react";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/Card";

/// In-app "bring your own AI" card. OpenShop ships no model: the user connects Claude,
/// ChatGPT or a local model over MCP. Copy the config, then the assistant can draft,
/// validate and *prepare* agreements - the user still signs every money action.
export default function AgentConnect() {
  const [copied, setCopied] = useState<"local" | "remote" | null>(null);
  const endpoint = process.env.NEXT_PUBLIC_MCP_URL || "http://localhost:3011/mcp";

  const config = `{
  "mcpServers": {
    "openshop": {
      "command": "node",
      "args": ["<path-to-openshop>/services/mcp/run.mjs"]
    }
  }
}`;

  const remote = `{
  "mcpServers": {
    "openshop": {
      "url": "${endpoint}",
      "headers": { "Authorization": "Bearer <OPENSHOP_AGENT_TOKEN>" }
    }
  }
}`;

  async function copy(which: "local" | "remote", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      toast.success(which === "local" ? "Desktop MCP config copied" : "Remote MCP config copied");
      setTimeout(() => setCopied(null), 1600);
    } catch {
      toast.error("Couldn&rsquo;t copy to the clipboard. Select and copy the config yourself.");
    }
  }

  return (
    <Card className="p-5">
      <CardHeader
        title="Connect your own AI"
        action={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-2/60 px-2.5 py-1 text-[11px] font-medium text-ink-2">
            <Robot size={14} />
            No model included
          </span>
        }
      />
      <p className="mt-2 text-sm leading-relaxed text-ink-2">
        Bring Claude, ChatGPT or a local model. It connects over MCP and can draft, validate
        and prepare agreements in kobo. Confirming gives you a verified sign link. The buyer or
        seller wallet signs. It never holds keys or moves money.
      </p>

      <div className="mt-4 space-y-3">
        <div className="rounded-xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">Desktop (Claude Desktop / local)</span>
            <button
              type="button"
              onClick={() => copy("local", config)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-2 transition-colors hover:text-ink"
            >
              {copied === "local" ? <Check size={13} /> : <Copy size={13} />}
              {copied === "local" ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface p-3 text-[11px] leading-relaxed text-ink">
            {config}
          </pre>
          <p className="mt-1.5 text-[11px] text-ink-2">
            Once published: <span className="font-mono">npx -y @openshop/mcp</span>
          </p>
        </div>

        <div className="rounded-xl border border-line bg-surface-2/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">Remote (Claude.ai / ChatGPT)</span>
            <button
              type="button"
              onClick={() => copy("remote", remote)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-medium text-ink-2 transition-colors hover:text-ink"
            >
              {copied === "remote" ? <Check size={13} /> : <Copy size={13} />}
              {copied === "remote" ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface p-3 text-[11px] leading-relaxed text-ink">
            {remote}
          </pre>
        </div>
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
