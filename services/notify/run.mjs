#!/usr/bin/env node
// OpenShop notification run entry — serves the notification API.
//
//   node services/notify/run.mjs                # serve the notification API
//   NOTIFY_PORT=3015 node services/notify/run.mjs  # custom port
//
// The web app points at this with NEXT_PUBLIC_NOTIFY_URL (default http://localhost:3015).

import { createNotifyServer } from './server.mjs';

const PORT = Number(process.env.NOTIFY_PORT ?? 3015);

const server = createNotifyServer();
server.listen(PORT, '127.0.0.1', () => {
  console.log(`notification API listening on http://127.0.0.1:${PORT}`);
  console.log(`  GET  /healthz`);
  console.log(`  GET  /api/v1/notifications/:address`);
  console.log(`  GET  /api/v1/notifications/:address/unread-count`);
  console.log(`  POST /api/v1/notifications/:address/read-all`);
  console.log(`  GET  /api/v1/prefs/:address`);
  console.log(`  PUT  /api/v1/prefs/:address`);
  console.log(`  POST /api/v1/ingest`);
});

// Graceful shutdown.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}
