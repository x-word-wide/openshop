// OpenShop OpenCode plugin: exposes the deterministic MCP tools (from
// services/mcp/server.mjs) as native OpenCode tools. The money gate is
// enforced here: every call passes through the security gate first.
import { Plugin } from "@opencode/plugin";
import { TOOLS, callTool } from "../mcp/server.mjs";
import { createSecurityGate, createFileAuditLog } from "../mcp/security-gate.mjs";
import { AgreementSession } from "../chat/tools.mjs";
import { ListingStore } from "../chat/listings.mjs";
import { NegotiationStore } from "../chat/offers.mjs";
import { resolveHandle as defaultResolveHandle } from "../chat/resolve.mjs";
import { readAgreement as defaultReadAgreement } from "../chat/chain.mjs";
import { emitApproval } from "./approvals.mjs";

function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

export function openShopPlugin({ session, gate, listings, offers } = {}) {
  const deps = {
    session: session ?? new AgreementSession(),
    resolveHandle: defaultResolveHandle,
    getAgreement: (id) => defaultReadAgreement(id),
    listings: listings ?? new ListingStore(),
    offers: offers ?? new NegotiationStore(),
    gate: gate ?? createSecurityGate({ auditLog: createFileAuditLog(process.env.MCP_AUDIT_LOG ?? new URL("../mcp/audit.jsonl", import.meta.url).pathname) }),
    onApproval: (approval) =>
      emitApproval(approval, {
        notifyUrl: process.env.NOTIFY_URL,
        ownerAddress: process.env.OPENSHOP_NOTIFY_ADDRESS,
      }),
  };
  return Plugin.define({
    id: "openshop",
    async setup(ctx) {
      ctx.tool.transform((editor) => {
        for (const tool of TOOLS) {
          editor.add({
            name: tool.name,
            description: tool.description,
            input: tool.inputSchema,
            execute: async (input) => {
              const decision = deps.gate.check(tool.name, {
                confirmed: input?.confirmed === true,
                agent: input?.agent ?? null,
                args: input ?? {},
              });
              if (decision.decision === "deny") throw new Error(decision.reason);
              if (decision.decision === "confirm_required") throw new Error(decision.reason);
              const result = await callTool(tool.name, input ?? {}, deps);
              return { content: JSON.stringify(jsonSafe(result)) };
            },
          });
        }
      });
    },
  });
}
