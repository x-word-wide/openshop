-- OpenShop indexer cache (build plan §1: "Postgres is an indexer cache only").
-- The chain is the source of truth; these tables are a replayable projection of on-chain
-- events. If they ever disagree with the chain, the chain wins.

-- Append-only normalized events (see services/indexer/indexer.mjs).
CREATE TABLE IF NOT EXISTS ledger_entries (
  id          bigserial PRIMARY KEY,
  surface     text        NOT NULL,               -- escrow | foodbarn | rental | ...
  event       text        NOT NULL,               -- Created | Funded | ...
  args        jsonb       NOT NULL DEFAULT '{}',  -- serialized event args (kobo as strings)
  block       bigint      NOT NULL,
  tx          text        NOT NULL,
  log_index   integer,                             -- event log index within the tx
  indexed_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tx, log_index)                          -- one row per on-chain log
);

CREATE INDEX IF NOT EXISTS ledger_entries_surface_event ON ledger_entries (surface, event);
CREATE INDEX IF NOT EXISTS ledger_entries_block ON ledger_entries (block);

-- Single-row cursor so the scanner resumes from the last indexed block. `scanned_hash`
-- is the hash of the block at `scanned_to`, used to detect a chain reset (a fresh chain
-- with the same id would otherwise silently mix two event histories).
CREATE TABLE IF NOT EXISTS indexer_state (
  id           boolean PRIMARY KEY DEFAULT true CHECK (id),
  scanned_to   bigint  NOT NULL DEFAULT 0,
  scanned_hash text
);
INSERT INTO indexer_state (id, scanned_to) VALUES (true, 0) ON CONFLICT (id) DO NOTHING;
