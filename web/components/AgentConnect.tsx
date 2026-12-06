"use client";

import { useState } from "react";
import { Check, Copy, Robot } from "@phosphor-icons/react";
import { Card, CardHeader } from "@/components/ui/Card";

/// In-app "bring your own AI" card. OpenShop ships no model: the user connects Claude,
/// ChatGPT or a local model over MCP. Copy the config, then the assistant can draft,
/// validate and *prepare* agreements — the user still signs every money action.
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
      setTimeout(() => setCopied(null), 1500);
    } catch {
      /* clipboard blocked — user can select manually */
    }
  }

  return (
    <Card className="p-5">
      <CardHeader
        title="Connect your own AI"
        action={
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-xs text-ink-2">
            <Robot size={14} />
            No model included
          </span>
        }
      />
      <p className="mt-2 text-sm text-ink-2">
        Bring Claude, ChatGPT or a local model. It connects over MCP and can draft, validate
        and prepare agreements in kobo. Confirming returns a verified sign link — the buyer or
        seller wallet signs. It never holds keys or moves money.
      </p>

      <div className="mt-4 space-y-3">
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-2">Desktop (Claude Desktop / local)</span>
            <button
              onClick={() => copy("local", config)}
              className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink"
            >
              {copied === "local" ? <Check size={13} /> : <Copy size={13} />}
              {copied === "local" ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="mt-1 overflow-x-auto rounded-lg border border-line bg-surface-2 p-3 text-[11px] leading-relaxed text-ink">
            {config}
          </pre>
          <p className="mt-1 text-[11px] text-ink-2">
            Once published: <span className="font-mono">npx -y @openshop/mcp</span>
          </p>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-ink-2">Remote (Claude.ai / ChatGPT)</span>
            <button
              onClick={() => copy("remote", remote)}
              className="inline-flex items-center gap-1 text-xs text-ink-2 hover:text-ink"
            >
              {copied === "remote" ? <Check size={13} /> : <Copy size={13} />}
              {copied === "remote" ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="mt-1 overflow-x-auto rounded-lg border border-line bg-surface-2 p-3 text-[11px] leading-relaxed text-ink">
            {remote}
          </pre>
        </div>
      </div>

      <p className="mt-3 text-xs text-ink-2">
        Confirm returns a sign link to <span className="font-mono">/deal/new</span>; your wallet
        signs. Full guide: <span className="font-mono">docs/AGENT.md</span>.
      </p>
    </Card>
  );
}
