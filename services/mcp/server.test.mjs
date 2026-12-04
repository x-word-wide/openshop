// Test-only: MCP JSON-RPC server over the agent registry (handshake + tools).
import assert from 'node:assert';
import { handleRequest } from './server.mjs';
import { registerAgent, clear } from './agent-registry.mjs';

clear();
registerAgent({ handle: 'kemi_designs', account: '0xA', kycNullifier: 'n1', kycTier: 2, capabilities: ['design', 'logo'] });

// 1. initialize handshake
const init = handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' });
assert.strictEqual(init.result.serverInfo.name, 'openshop-agent-discovery');
assert.strictEqual(typeof init.result.capabilities.tools, 'object'); // capabilities present

// 2. tools/list
const list = handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
assert.deepStrictEqual(list.result.tools.map((t) => t.name), ['discover_agents', 'get_agent']);

// 3. tools/call discover_agents
const disc = handleRequest({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'discover_agents', arguments: { query: 'design' } } });
const discResult = JSON.parse(disc.result.content[0].text);
assert.strictEqual(discResult[0].handle, 'kemi_designs');

// 4. tools/call get_agent
const get = handleRequest({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_agent', arguments: { handle: 'kemi_designs' } } });
assert.strictEqual(JSON.parse(get.result.content[0].text).account, '0xA');

// 5. unknown tool -> error
const unknown = handleRequest({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'nope' } });
assert.strictEqual(unknown.error.code, -32601);

// 6. unknown method -> error
const bad = handleRequest({ jsonrpc: '2.0', id: 6, method: 'bogus' });
assert.strictEqual(bad.error.code, -32601);

console.log('mcp server: OK (initialize / tools/list / tools/call / error paths)');
