#!/usr/bin/env node
// Entry point for the local (stdio) OpenShop MCP server — used by desktop AI clients
// such as Claude Desktop. Remote/HTTP connectors use `http.mjs` instead.
//
//   node services/mcp/run.mjs
//
// The process speaks newline-delimited JSON-RPC 2.0 on stdin/stdout. It holds no keys.
//
// The security gate (BuyChat 3.0 plan P1 §4) is enabled by default: every tool call is
// classified (read/write/money), unknown tools are denied, money ops require the
// two-call confirm gate, and every decision is appended to an audit log.
import { runStdioServer } from './server.mjs';
import { createSecurityGate, createFileAuditLog } from './security-gate.mjs';

const auditPath = process.env.MCP_AUDIT_LOG ?? new URL('./audit.jsonl', import.meta.url).pathname;

runStdioServer({
  gate: createSecurityGate({ auditLog: createFileAuditLog(auditPath) }),
});
