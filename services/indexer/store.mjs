// Indexer store abstraction. v1 uses a replayable JSON ledger; production swaps in
// Postgres (the indexer is a cache only — the chain is the source of truth). Both backends
// expose the same interface:
//
//   load()            -> { scannedTo: bigint, events: [...] }
//   save(ledger)      -> persist { scannedTo, events } (idempotent upsert)
//
// Select the backend with `STORE=postgres` + `DATABASE_URL` (requires `npm i pg`); default
// is the JSON ledger at services/indexer/ledger.json.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

/// JSON ledger (v1 default).
export function createJsonStore(path = join(__dirname, 'ledger.json')) {
  function load() {
    if (!existsSync(path)) return { scannedTo: 0n, events: [], scannedHash: null };
    const l = JSON.parse(readFileSync(path, 'utf8'));
    return { scannedTo: BigInt(l.scannedTo), events: l.events ?? [], scannedHash: l.scannedHash ?? null };
  }
  function save(ledger) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(
      path,
      JSON.stringify(
        { scannedTo: ledger.scannedTo.toString(), scannedHash: ledger.scannedHash ?? null, events: ledger.events },
        null,
        2,
      ),
    );
  }
  return { load, save };
}

/// Postgres cache (production). Uses the schema in ./schema.sql.
export async function createPostgresStore(dsn = process.env.DATABASE_URL) {
  if (!dsn) throw new Error('DATABASE_URL not set (STORE=postgres)');
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: dsn });

  async function load() {
    const { rows } = await pool.query('SELECT scanned_to, scanned_hash FROM indexer_state WHERE id = true');
    const scannedTo = BigInt(rows[0]?.scanned_to ?? 0);
    const scannedHash = rows[0]?.scanned_hash ?? null;
    const { rows: events } = await pool.query(
      'SELECT surface, event, args, block, tx, log_index FROM ledger_entries ORDER BY block ASC, log_index ASC',
    );
    return {
      scannedTo,
      scannedHash,
      events: events.map((r) => ({
        surface: r.surface,
        event: r.event,
        args: r.args,
        block: r.block.toString(),
        logIndex: r.log_index?.toString(),
        tx: r.tx,
      })),
    };
  }

  async function save(ledger) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const e of ledger.events) {
        await client.query(
          `INSERT INTO ledger_entries (surface, event, args, block, tx, log_index)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (tx, log_index) DO NOTHING`,
          [e.surface, e.event, JSON.stringify(e.args ?? {}), BigInt(e.block), e.tx, e.logIndex ? Number(e.logIndex) : null],
        );
      }
      await client.query('UPDATE indexer_state SET scanned_to = $1, scanned_hash = $2 WHERE id = true', [ledger.scannedTo.toString(), ledger.scannedHash ?? null]);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return { load, save };
}

export default { createJsonStore, createPostgresStore };
