// OpenShop indexer → notification bridge.
//
// Forwards on-chain events from the indexer's ledger to the notification service for
// user-facing alerts. This is the glue between the indexer (which indexes events) and
// the notification service (which maps events to notifications).
//
// Design: the indexer's JSON ledger is the source of truth and is kept fresh by the
// indexer's own poll loop (services/indexer/run.mjs). This bridge polls that ledger and
// forwards only events it has not seen before, tracked by a persistent cursor. Polling the
// ledger (rather than a live watchContractEvent subscription) is robust: it survives
// restarts, missed blocks, and chain resets, and it never depends on a long-lived RPC
// subscription staying alive.
//
// Usage:
//   node services/indexer/notify-bridge.mjs
//
// Env:
//   NOTIFY_URL   (default http://127.0.0.1:3015) — notification service URL
//   LEDGER_PATH  (default services/indexer/ledger.json) — indexer ledger to poll
//   BRIDGE_POLL_MS (default 5000) — how often to poll the ledger
//   BRIDGE_CURSOR (default services/indexer/.notify-cursor.json) — cursor state file

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const NOTIFY_URL = process.env.NOTIFY_URL ?? 'http://127.0.0.1:3015';
const LEDGER_PATH = process.env.LEDGER_PATH ?? join(__dirname, 'ledger.json');
const POLL_MS = Number(process.env.BRIDGE_POLL_MS ?? 5000);
const CURSOR_PATH = process.env.BRIDGE_CURSOR ?? join(__dirname, '.notify-cursor.json');

/// Create an event handler that forwards a single event to the notification service.
export function bridgeToNotifications({ notifyUrl = NOTIFY_URL } = {}) {
  return async (event) => {
    try {
      const res = await fetch(`${notifyUrl}/api/v1/ingest`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(event),
      });
      if (!res.ok) {
        console.error(`notification ingest failed: ${res.status} ${res.statusText}`);
      }
    } catch (err) {
      console.error(`notification ingest error: ${err.message}`);
    }
  };
}

/// Escrow lifecycle events other than `Created` carry only `agreementId` — the on-chain
/// event does not emit the parties. The notification service needs buyer/seller to resolve
/// recipients, so we look up the agreement's `Created` event (which the indexer enriches
/// with both parties from the createAgreement calldata) and attach them to the event args.
/// Returns the event unchanged if it is not an escrow lifecycle event or the parties are
/// unknown. Pure over the provided ledger events.
export function enrichEscrowParties(event, ledgerEvents) {
  if (event.surface !== 'escrow') return event;
  const needsParties = ['Funded', 'MilestoneReleased', 'Disputed', 'Resolved', 'HoldbackReleased'];
  if (!needsParties.includes(event.event)) return event;
  const id = event.args?.agreementId;
  if (!id) return event;
  // Already enriched (defensive — shouldn't happen for these event types).
  if (event.args.buyer && event.args.seller) return event;
  const created = ledgerEvents.find(
    (e) => e.surface === 'escrow' && e.event === 'Created' && e.args?.agreementId === id,
  );
  if (!created?.args?.buyer || !created?.args?.seller) return event;
  return {
    ...event,
    args: { ...event.args, buyer: created.args.buyer, seller: created.args.seller },
  };
}

/// Load the cursor: { count, fingerprint }. `count` is the number of ledger events already
/// forwarded; `fingerprint` is `${scannedTo}:${scannedHash}` of the ledger the cursor was
/// written against. A fingerprint mismatch means the ledger was reset (chain reset) and the
/// count is meaningless, so the cursor restarts from 0.
function loadCursor() {
  try {
    const c = JSON.parse(readFileSync(CURSOR_PATH, 'utf8'));
    return { count: Number(c.count) || 0, fingerprint: c.fingerprint ?? null };
  } catch {
    return { count: 0, fingerprint: null };
  }
}

function saveCursor(cursor) {
  mkdirSync(dirname(CURSOR_PATH), { recursive: true });
  writeFileSync(CURSOR_PATH, JSON.stringify(cursor, null, 2));
}

function loadLedger() {
  try {
    const l = JSON.parse(readFileSync(LEDGER_PATH, 'utf8'));
    return {
      scannedTo: l.scannedTo ?? '0',
      scannedHash: l.scannedHash ?? null,
      events: l.events ?? [],
    };
  } catch {
    return null; // ledger not written yet
  }
}

/// Run standalone: poll the indexer ledger and forward new events.
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(`indexer → notification bridge`);
  console.log(`  notification service: ${NOTIFY_URL}`);
  console.log(`  ledger: ${LEDGER_PATH}`);
  console.log(`  poll interval: ${POLL_MS / 1000}s`);
  console.log('');

  const onEvent = bridgeToNotifications();
  let cursor = loadCursor();
  let lastFingerprint = null;

  const poll = async () => {
    const ledger = loadLedger();
    if (!ledger) return; // ledger not written yet — indexer hasn't scanned

    const fingerprint = `${ledger.scannedTo}:${ledger.scannedHash}`;
    // Ledger was reset (chain reset / re-scan): restart from the beginning.
    if (lastFingerprint !== null && fingerprint !== lastFingerprint && ledger.events.length < cursor.count) {
      console.log('ledger reset detected — restarting cursor from 0');
      cursor = { count: 0, fingerprint };
    }
    lastFingerprint = fingerprint;

    // Forward any events beyond the cursor. Escrow lifecycle events are enriched with
    // the agreement's parties (resolved from the Created event) so the notification
    // service can resolve recipients.
    const fresh = ledger.events.slice(cursor.count);
    for (const event of fresh) {
      await onEvent(enrichEscrowParties(event, ledger.events));
    }
    if (fresh.length > 0) {
      cursor = { count: ledger.events.length, fingerprint };
      saveCursor(cursor);
      console.log(`forwarded ${fresh.length} event(s) (cursor now ${cursor.count})`);
    }
  };

  // Run once immediately, then on an interval.
  poll().catch((e) => console.error(`poll error: ${e.message}`));
  const timer = setInterval(() => {
    poll().catch((e) => console.error(`poll error: ${e.message}`));
  }, POLL_MS);

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      console.log('\nshutting down...');
      clearInterval(timer);
      process.exit(0);
    });
  }
}
