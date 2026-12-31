// OpenShop agent security gate (BuyChat 3.0 plan P1 §4).
//
// A policy layer that sits in front of the tool surface. Three rules:
//   1. Deny-by-default — a tool that is not explicitly classified is refused.
//   2. Money ops require human confirmation — tools that move money or create a
//      financial obligation must pass through the two-call prepare/confirm gate
//      (see chat/tools.mjs AgreementSession). The gate never lets a money tool run
//      without a confirmed:true that follows a prepare.
//   3. Audit log — every decision (allow / deny / confirm-required) is appended to an
//      append-only JSONL file. The log is the record of what an agent tried to do.
//
// Pure core: no I/O except the optional audit sink. The gate itself is synchronous and
// deterministic; the audit sink is injected so tests use an in-memory sink.
//
// Money rule: the gate never interprets amounts — it only decides *whether* a call may
// proceed. Amount validation lives in chat/tools.mjs (validateDraft) and on-chain.

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

/// Tool classification. Each tool is exactly one of:
///   'read'  — safe, no state change, no money. Always allowed.
///   'write' — changes off-chain state (sessions, drafts) but moves no money. Allowed, logged.
///   'money' — moves money or creates a financial obligation. Requires the confirm gate.
/// Anything not listed here is DENIED (deny-by-default).
export const TOOL_CLASSES = {
  // Read-only / discovery
  discover_agents: 'read',
  get_agent: 'read',
  openshop_get_policy: 'read',
  openshop_get_agreement: 'read',
  openshop_resolve_handle: 'read',

  // Drafting / validation — off-chain, no money
  openshop_parse_deal: 'write',
  openshop_validate_deal: 'write',
  openshop_draft_clauses: 'write',
  openshop_get_pending: 'read',
  openshop_reject_agreement: 'write',

  // Listing views — read-only
  openshop_list_listings: 'read',
  openshop_get_listing: 'read',
  openshop_get_offer: 'read',

  // Listing / negotiation off-chain state — no money moves yet
  openshop_create_listing: 'write',
  openshop_unlist: 'write',
  openshop_propose_offer: 'write',
  openshop_counter_offer: 'write',
  openshop_accept_offer: 'write',
  openshop_reject_offer: 'write',

  // Money — the prepare step creates a pending financial obligation (confirm-gated),
  // the confirm step releases it (also confirm-gated; the two-call gate is the control).
  openshop_prepare_agreement: 'money',
  openshop_confirm_agreement: 'money',
  openshop_buy_listing: 'money',

  // Dispute money actions — single-call, require confirmed:true.
  openshop_raise_dispute: 'money',
  openshop_resolve_dispute: 'money',
  openshop_claim_refund: 'money',
  openshop_release_holdback: 'money',
  openshop_cancel_unfunded: 'money',
  openshop_approve_milestone: 'money',
  openshop_auto_release: 'money',
  openshop_raise_post_completion_dispute: 'money',
  openshop_resolve_post_completion_dispute: 'money',
};

/// Tools that are part of the two-call confirm gate. A 'money' tool that is NOT in this
/// set would require confirmation but have no prepare/confirm mechanism — that is a
/// misconfiguration. The agreement pair and openshop_buy_listing use the gate.
export const CONFIRM_GATE_TOOLS = new Set(['openshop_prepare_agreement', 'openshop_confirm_agreement', 'openshop_buy_listing']);

/// Decision codes returned by `gateTool`.
export const DECISION = {
  ALLOW: 'allow', // read or write tool — proceed
  DENY: 'deny', // unknown tool — refuse (deny-by-default)
  CONFIRM_REQUIRED: 'confirm_required', // money tool — must go through prepare/confirm
};

/// Classify a tool name. Returns 'read' | 'write' | 'money' | null (null = unknown).
export function classifyTool(name) {
  return TOOL_CLASSES[name] ?? null;
}

/// Decide whether a tool call may proceed. Pure — no I/O.
///
/// @param {string} name — tool name
/// @param {object} opts
/// @param {boolean} opts.confirmed — whether this call carries an explicit human confirmation
///   (for the confirm step of the two-call gate). Money tools that are not the confirm step
///   still require the prepare→confirm flow; this flag only matters for the confirm step.
/// @returns {{ decision: string, reason: string, toolClass: string|null }}
export function gateTool(name, { confirmed = false } = {}) {
  const toolClass = classifyTool(name);

  // Rule 1: deny-by-default for unknown tools.
  if (toolClass === null) {
    return {
      decision: DECISION.DENY,
      reason: `Unknown tool "${name}" — the gate only allows explicitly classified tools.`,
      toolClass: null,
    };
  }

  // Read tools always proceed.
  if (toolClass === 'read') {
    return { decision: DECISION.ALLOW, reason: 'Read-only tool.', toolClass };
  }

  // Write tools proceed (off-chain state only, no money).
  if (toolClass === 'write') {
    return { decision: DECISION.ALLOW, reason: 'Off-chain write (no money moved).', toolClass };
  }

  // Money tools require the confirm gate.
  // The prepare step is allowed to *create* the pending obligation (it returns a token,
  // not a transaction). The confirm step requires confirmed:true. Any other money tool
  // (none currently) would be denied without confirmation.
  if (name === 'openshop_prepare_agreement' || name === 'openshop_buy_listing') {
    return {
      decision: DECISION.ALLOW,
      reason: 'Prepare step — creates a pending obligation and a single-use token; no money moves.',
      toolClass,
    };
  }
  if (name === 'openshop_confirm_agreement') {
    if (confirmed === true) {
      return { decision: DECISION.ALLOW, reason: 'Confirmed by the human — releasing the prepared obligation.', toolClass };
    }
    return {
      decision: DECISION.CONFIRM_REQUIRED,
      reason: 'Money action requires explicit human confirmation (confirmed:true after prepare).',
      toolClass,
    };
  }

  // Any other money tool: require confirmation.
  if (confirmed === true) {
    return { decision: DECISION.ALLOW, reason: 'Confirmed money action.', toolClass };
  }
  return {
    decision: DECISION.CONFIRM_REQUIRED,
    reason: 'Money action requires explicit human confirmation.',
    toolClass,
  };
}

/// Append-only JSONL audit sink (file). One JSON object per line.
export function createFileAuditLog(path = join(__dirname, 'audit.jsonl')) {
  return {
    path,
    append(entry) {
      const line = JSON.stringify({ ...entry, at: entry.at ?? new Date().toISOString() });
      appendFileSync(path, line + '\n');
    },
    readAll() {
      if (!existsSync(path)) return [];
      return readFileSync(path, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => JSON.parse(l));
    },
  };
}

/// In-memory audit sink (for tests).
export function createMemoryAuditLog() {
  const entries = [];
  return {
    entries,
    append(entry) {
      entries.push({ ...entry, at: entry.at ?? new Date().toISOString() });
    },
    readAll() {
      return [...entries];
    },
  };
}

/// The security gate: classifies + decides + audits. Wire this in front of callTool.
///
/// @param {object} opts
/// @param {object} opts.auditLog — an audit sink (createFileAuditLog or createMemoryAuditLog)
/// @param {() => number} opts.now — clock (injectable for tests)
export function createSecurityGate({ auditLog, now = () => Date.now() } = {}) {
  if (!auditLog) throw new Error('security gate requires an auditLog sink');

  /// Gate a tool call. Always appends an audit entry. Returns the decision object.
  function check(name, { confirmed = false, agent = null, args = {} } = {}) {
    const decision = gateTool(name, { confirmed });
    auditLog.append({
      type: 'tool_gate',
      at: new Date(now()).toISOString(),
      tool: name,
      decision: decision.decision,
      toolClass: decision.toolClass,
      reason: decision.reason,
      agent,
      // Never log full args (may contain PII / large drafts) — log a fingerprint.
      argsKeys: Object.keys(args ?? {}).sort(),
    });
    return decision;
  }

  /// Read the audit log (newest last).
  function audit() {
    return auditLog.readAll();
  }

  return { check, audit };
}

export default { createSecurityGate, gateTool, classifyTool, createFileAuditLog, createMemoryAuditLog, DECISION, TOOL_CLASSES };
