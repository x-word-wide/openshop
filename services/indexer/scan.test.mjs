// Test-only: indexer scan chunking, RPC range-cap adaptation, checkpoints and resets.
import assert from 'node:assert';
import { scan } from './indexer.mjs';

const TARGET = {
  name: 'escrow',
  address: '0x1111111111111111111111111111111111111111',
  abi: [],
};

function memoryStore(initial = null) {
  let ledger = initial ?? { scannedTo: 0n, events: [], scannedHash: null };
  let saves = 0;
  return {
    load: async () => ({
      scannedTo: ledger.scannedTo,
      events: [...ledger.events],
      scannedHash: ledger.scannedHash,
    }),
    save: async (l) => {
      saves += 1;
      ledger = {
        scannedTo: l.scannedTo,
        events: [...l.events],
        scannedHash: l.scannedHash,
      };
    },
    peek: () => ledger,
    saves: () => saves,
  };
}

function fakeClient({ latest, maxRange = null }) {
  const calls = [];
  const blocks = [];
  return {
    calls,
    blocks,
    getBlockNumber: async () => latest,
    getLogs: async ({ address, fromBlock, toBlock }) => {
      calls.push({ address, fromBlock, toBlock });
      if (maxRange !== null && toBlock - fromBlock + 1n > maxRange) {
        const err = new Error(`eth_getLogs is limited to a ${maxRange} range`);
        throw err;
      }
      return [];
    },
    getBlock: async ({ blockNumber }) => {
      blocks.push(blockNumber);
      return { hash: `0xhash${blockNumber}` };
    },
  };
}

// 1. Large requested window is capped by the RPC and retried in allowed windows.
{
  const store = memoryStore();
  const client = fakeClient({ latest: 250n, maxRange: 50n });
  const events = await scan(0n, {
    client,
    store,
    targets: [TARGET],
    startBlock: 100n,
    logRange: 100n,
  });
  assert.deepStrictEqual(events, []);
  // First call fails (range 100 > 50), then exactly four 50-block (or smaller) windows.
  assert.strictEqual(client.calls[0].fromBlock, 100n);
  assert.strictEqual(client.calls[0].toBlock, 199n);
  const okCalls = client.calls.slice(1);
  assert.deepStrictEqual(
    okCalls.map((c) => [c.fromBlock, c.toBlock]),
    [
      [100n, 149n],
      [150n, 199n],
      [200n, 249n],
      [250n, 250n],
    ],
  );
  for (const c of okCalls) assert.ok(c.toBlock - c.fromBlock + 1n <= 50n);
  // Addresses are queried together in a single request per window.
  for (const c of okCalls) assert.deepStrictEqual(c.address, [TARGET.address]);
  const saved = store.peek();
  assert.strictEqual(saved.scannedTo, 250n);
  assert.strictEqual(saved.scannedHash, '0xhash250');
  assert.ok(store.saves() >= 1);
}

// 2. Resumes from scannedTo + 1 without re-querying old blocks.
{
  const store = memoryStore({ scannedTo: 250n, events: [], scannedHash: '0xhash250' });
  const client = fakeClient({ latest: 270n });
  await scan(0n, {
    client,
    store,
    targets: [TARGET],
    startBlock: 100n,
    logRange: 10n,
  });
  assert.deepStrictEqual(
    client.calls.map((c) => [c.fromBlock, c.toBlock]),
    [
      [251n, 260n],
      [261n, 270n],
    ],
  );
  assert.strictEqual(store.peek().scannedTo, 270n);
  assert.strictEqual(store.peek().scannedHash, '0xhash270');
}

// 3. A chain reset (block hash mismatch) clears stale events and re-scans from the
//    deployment floor, never from block 0.
{
  const store = memoryStore({
    scannedTo: 36n,
    events: [{ event: 'StaleFromAnvil' }],
    scannedHash: '0xoldhash',
  });
  const client = fakeClient({ latest: 120n });
  await scan(0n, {
    client,
    store,
    targets: [TARGET],
    startBlock: 100n,
    logRange: 10n,
  });
  const saved = store.peek();
  assert.deepStrictEqual(saved.events, []);
  assert.strictEqual(saved.scannedTo, 120n);
  assert.strictEqual(client.calls[0].fromBlock, 100n);
}

// 4. Nothing to scan when latest is behind (or equal to) the deployment floor.
{
  const store = memoryStore();
  const client = fakeClient({ latest: 90n });
  const events = await scan(0n, {
    client,
    store,
    targets: [TARGET],
    startBlock: 100n,
    logRange: 10n,
  });
  assert.deepStrictEqual(events, []);
  assert.strictEqual(client.calls.length, 0);
  assert.strictEqual(store.saves(), 0);
}

console.log('indexer scan: OK (chunking + RPC range adaptation + resume + reset floor)');
