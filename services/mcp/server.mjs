// OpenShop agent-discovery MCP server (build plan §4.9/§4.10, ERC-8004 DRAFT). A minimal
// Model Context Protocol server over stdio (newline-delimited JSON-RPC 2.0) that exposes
// the in-memory registry as tools. `handleRequest` is pure/testable; `runStdioServer` is
// the transport.
import { discover, getAgent } from './agent-registry.mjs';

const TOOLS = [
  {
    name: 'discover_agents',
    description: 'Discover OpenShop agents by handle substring or capability.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Handle substring or capability to match' } },
    },
  },
  {
    name: 'get_agent',
    description: 'Get an OpenShop agent by @handle.',
    inputSchema: {
      type: 'object',
      properties: { handle: { type: 'string' } },
      required: ['handle'],
    },
  },
];

/// Handle a single JSON-RPC 2.0 request; returns a response object (or undefined for
/// notifications). Implements the MCP handshake + tool surface.
export function handleRequest(req) {
  const id = req?.id;
  switch (req?.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: { name: 'openshop-agent-discovery', version: '0.1.0' },
        },
      };
    case 'tools/list':
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    case 'tools/call': {
      const { name, arguments: args } = req.params ?? {};
      const tool = TOOLS.find((t) => t.name === name);
      if (!tool) {
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } };
      }
      const result = name === 'discover_agents' ? discover(args?.query ?? '') : getAgent(args?.handle);
      return {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(result) }], isError: false },
      };
    }
    default:
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req?.method}` } };
  }
}

/// stdio transport: read newline-delimited JSON-RPC from stdin, write responses to stdout.
export function runStdioServer() {
  process.stdin.setEncoding('utf8');
  let buf = '';
  process.stdin.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let req;
      try {
        req = JSON.parse(line);
      } catch {
        continue;
      }
      const res = handleRequest(req);
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    }
  });
}

export default { handleRequest, runStdioServer };
