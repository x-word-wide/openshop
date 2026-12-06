// OpenShop indexer run entry — serves the wallet/activity API over the JSON ledger.
//
//   node services/indexer/run.mjs                # serve the existing ledger
//   node services/indexer/run.mjs --scan         # scan the chain first, then serve
//   PORT=3007 node services/indexer/run.mjs      # custom port
//
// The web app points at this with NEXT_PUBLIC_INDEXER_URL (default http://localhost:3007).
import { startServer } from './server.mjs';
import { scan } from './indexer.mjs';

const PORT = Number(process.env.PORT ?? 3007);

if (process.argv.includes('--scan')) {
  const events = await scan(0n);
  console.log(`indexed ${events.length} events`);
}

const server = startServer(PORT);
console.log(`indexer API listening on http://localhost:${PORT}`);
console.log(`  GET /healthz`);
console.log(`  GET /api/v1/wallet/0x…`);
console.log(`  GET /api/v1/activity`);

// Graceful shutdown.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
