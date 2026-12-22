// OpenShop indexer run entry — serves the wallet/activity API over the JSON ledger.
//
//   node services/indexer/run.mjs                # serve the existing ledger
//   node services/indexer/run.mjs --scan         # scan the chain first, then serve
//   PORT=3007 node services/indexer/run.mjs      # custom port
//
// The web app points at this with NEXT_PUBLIC_INDEXER_URL (default http://localhost:3007).
//
// The server re-reads the ledger on every request, so a running scan is reflected
// immediately. By default we keep the ledger fresh with a resumable poll loop
// (scan() resumes from scannedTo + 1); set INDEXER_POLL_MS=0 to disable and serve a
// static ledger instead.
import { startServer } from './server.mjs';
import { scan } from './indexer.mjs';

const PORT = Number(process.env.PORT ?? 3007);
const POLL_MS = Number(process.env.INDEXER_POLL_MS ?? 15_000);

if (process.argv.includes('--scan')) {
  const events = await scan(0n);
  console.log(`indexed ${events.length} events`);
}

const server = startServer(PORT);
console.log(`indexer API listening on http://localhost:${PORT}`);
console.log(`  GET /healthz`);
console.log(`  GET /api/v1/wallet/0x…`);
console.log(`  GET /api/v1/activity`);

// Keep the ledger fresh: resumable incremental scan on an interval. scan() resumes from
// scannedTo + 1, so repeated calls only pick up new blocks. Errors are logged and retried
// on the next tick (a transient RPC failure must not kill the server).
let scanning = false;
let pollTimer = null;
if (POLL_MS > 0) {
  const poll = async () => {
    if (scanning) return; // previous tick still running — skip, don't overlap
    scanning = true;
    try {
      const events = await scan();
      if (events.length > 0) console.log(`indexed ${events.length} new event(s)`);
    } catch (e) {
      console.error(`scan failed (will retry): ${e.message}`);
    } finally {
      scanning = false;
    }
  };
  pollTimer = setInterval(poll, POLL_MS);
  console.log(`  polling chain every ${POLL_MS / 1000}s (INDEXER_POLL_MS=0 to disable)`);
}

// Graceful shutdown.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    if (pollTimer) clearInterval(pollTimer);
    server.close(() => process.exit(0));
  });
}
