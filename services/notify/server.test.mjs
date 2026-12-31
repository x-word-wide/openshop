// Test-only: notification HTTP server — push-token registry + push delivery on ingest.
import assert from 'node:assert';
import { createNotifyServer } from './server.mjs';
import { createMemoryStore } from './store.mjs';

const ADDRESS = '0x1111111111111111111111111111111111111111';
const TOKEN = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]';

const store = createMemoryStore();
const pushed = [];
const fetchImpl = async (url, init) => {
  pushed.push({ url, body: JSON.parse(init.body) });
  return new Response(JSON.stringify({ data: [] }), { status: 200 });
};
const server = createNotifyServer({ store, fetchImpl });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

async function call(method, path, body) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json() };
}

try {
  // Register a push token for a wallet.
  const reg = await call('PUT', `/api/v1/push-token/${ADDRESS}`, { token: TOKEN });
  assert.strictEqual(reg.status, 200);
  assert.deepStrictEqual(reg.json.tokens, [TOKEN]);
  assert.deepStrictEqual((await call('GET', `/api/v1/push-token/${ADDRESS}`)).json.tokens, [TOKEN]);

  // Invalid tokens are rejected.
  assert.strictEqual((await call('PUT', `/api/v1/push-token/${ADDRESS}`, { token: 'nope' })).status, 400);

  // An approval event pings the registered device.
  const ingest = await call('POST', '/api/v1/ingest', {
    surface: 'approval',
    event: 'Requested',
    tx: 'token-1',
    logIndex: '0',
    args: { account: ADDRESS },
  });
  assert.strictEqual(ingest.status, 200);
  assert.strictEqual(ingest.json.notification.type, 'approval_requested');
  assert.strictEqual(ingest.json.pushed, 1);
  assert.strictEqual(pushed.length, 1);
  assert.strictEqual(pushed[0].url, 'https://exp.host/--/api/v2/push/send');
  assert.strictEqual(pushed[0].body[0].to, TOKEN);
  assert.strictEqual(pushed[0].body[0].title, 'Approval needed');
  assert.strictEqual(pushed[0].body[0].data.approval, true);

  // Muting the agent category stops the push (the notification is still recorded).
  await call('PUT', `/api/v1/prefs/${ADDRESS}`, { prefs: { agent: false } });
  const muted = await call('POST', '/api/v1/ingest', {
    surface: 'approval',
    event: 'Expired',
    tx: 'token-1',
    logIndex: '1',
    args: { account: ADDRESS },
  });
  assert.strictEqual(muted.json.notification.type, 'approval_expired');
  assert.strictEqual(muted.json.pushed, 0);
  assert.strictEqual(pushed.length, 1);

  // Unregistering stops future pushes.
  await call('PUT', `/api/v1/prefs/${ADDRESS}`, { prefs: { agent: true } });
  await call('DELETE', `/api/v1/push-token/${ADDRESS}`, { token: TOKEN });
  assert.deepStrictEqual((await call('GET', `/api/v1/push-token/${ADDRESS}`)).json.tokens, []);
  const gone = await call('POST', '/api/v1/ingest', {
    surface: 'approval',
    event: 'Confirmed',
    tx: 'token-1',
    logIndex: '2',
    args: { account: ADDRESS },
  });
  assert.strictEqual(gone.json.pushed, 0);

  console.log('OK: push-token registry + approval push on ingest (prefs gate, unregister)');
} finally {
  await new Promise((resolve) => server.close(resolve));
}
