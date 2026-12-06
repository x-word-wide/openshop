#!/usr/bin/env node
// Entry point for the local (stdio) OpenShop MCP server — used by desktop AI clients
// such as Claude Desktop. Remote/HTTP connectors use `http.mjs` instead.
//
//   node services/mcp/run.mjs
//
// The process speaks newline-delimited JSON-RPC 2.0 on stdin/stdout. It holds no keys.
import { runStdioServer } from './server.mjs';

runStdioServer();
