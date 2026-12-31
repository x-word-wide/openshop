# OpenShop indexer

Read-only projection of on-chain events into (a) per-address NGN balances and (b) a
time-ordered activity feed. The chain is the source of truth; the JSON ledger is just a
replayable cache (swap it for Postgres in production — the HTTP surface doesn't change).

## Files

| File | Role |
|---|---|
| `indexer.mjs` | scans all deployed surfaces → normalized events → ledger |
| `surfaces.mjs` | surface registry — every contract + its ABI/address (env-overridable) |
| `projection.mjs` | pure replay: FoodBarn balance math + escrow attribution + activity feed (no I/O) |
| `store.mjs` | store abstraction — JSON ledger (v1) or Postgres (`STORE=postgres`) |
| `schema.sql` | Postgres DDL for the production cache (`ledger_entries`, `indexer_state`) |
| `server.mjs` | dependency-free HTTP read API over the projection |
| `run.mjs` | serves the API (optionally `--scan` first) |
| `projection.test.mjs` | balance/attribution/feed invariants (`node projection.test.mjs`) |

## Run

```sh
# 1. (once) index the chain into ledger.json — needs RPC_URL
RPC_URL=https://sepolia.base.org node services/indexer/demo.mjs

# 2. serve the wallet/activity API
node services/indexer/run.mjs            # -> http://localhost:3007

# or do both in one process
node services/indexer/run.mjs --scan
```

## Endpoints

| Route | Returns |
|---|---|
| `GET /healthz` | `{ ok, scannedTo, eventCount }` |
| `GET /api/v1/wallet/0x…` | `{ address, balance, activity }` — NGN kobo balances + personal feed |
| `GET /api/v1/activity?limit=&address=` | global feed (agent rail) |

The web app polls these via `NEXT_PUBLIC_INDEXER_URL` (default `http://localhost:3007`),
set in `web/.env.local`. The wallet bar shows `balance.available` (spendable cash),
`balance.lockedKobo` (escrow committed as buyer) and `balance.foodOnly`; the agent rail
renders `/api/v1/activity`.

## Scan configuration

The scanner queries `eth_getLogs` in bounded windows for all deployed surfaces in one
request per window, and checkpoints progress while catching up so a long backfill resumes
after a restart. If the RPC rejects a window as too large, the scanner automatically shrinks
to the RPC's advertised cap and retries (Base Sepolia's `sepolia.base.org` caps at 200
blocks; `base-sepolia-rpc.publicnode.com` allows 50 000).

| Env | Default | Purpose |
|---|---|---|
| `RPC_URL` | `http://localhost:8545` | JSON-RPC endpoint |
| `CHAIN` | inferred (`sepolia` if `RPC_URL` contains sepolia) | selects Base Sepolia defaults |
| `INDEXER_START_BLOCK` | `66070578` on Sepolia, `0` locally | first block scanned; Sepolia starts at the canonical deployment block instead of block 0 |
| `INDEXER_LOG_RANGE` | `10000` | preferred `eth_getLogs` block span (auto-shrinks to the RPC cap) |
| `INDEXER_CHECKPOINT_MS` | `5000` | how often catch-up progress is persisted |
| `INDEXER_POLL_MS` | `15000` | resumable poll interval (`0` disables) |

Liveness/chain-reset guard: if the stored block hash at `scannedTo` no longer matches,
the ledger is cleared and rebuilt from the deployment floor.

## Production store (Postgres)

v1 writes a replayable JSON ledger. For production, apply `schema.sql` and run with
`STORE=postgres DATABASE_URL=postgres://…` (`npm i pg` first). `store.mjs` exposes the same
`load`/`save` interface for both backends, so the scanner, API and projection are unchanged.
The chain remains the source of truth — this is a cache, never a ledger of record.

## What's derived vs. deferred

- **FoodBarn NGN balance** — exact replay of `Funded`/`FoodOnlyMinted`/`BoxesMarked`/
  `Dispatched`/`Refunded`. The wallet-bar figure is `available` (spendable cash), never a
  rounded or float value.
- **Escrow party attribution** — the scanner decodes each `Created` tx's
  `createAgreement(buyer, seller, …)` calldata to recover parties, so escrow events are
  attributed to **both** buyer and seller in the per-address feed, and the buyer's
  funded-but-unreleased kobo surfaces as `balance.lockedKobo`. (Re-scan from genesis after
  upgrading the ledger to backfill parties onto historical events.)
- **Deal-kind + Stake attribution** — Rental/Swap/Task/Subscription/Stake events carry IDs
  (`bookingId`/`swapId`/`marketId`…), not parties. They render in the global feed; per-address
  attribution for those still needs an ID→party map per vault. Deferred.
- **All 25 surfaces** — the scanner is config-driven (`surfaces.mjs`); it watches every
  deployed contract and skips `0x0` addresses automatically. Today only EscrowVault +
  FoodBarnVault have local-Anvil defaults, and the Sepolia set in `services/config.mjs`
  covers the 10 deployed contracts. As deploy gate #1 lands the deal-kind + Stake vaults,
  add their address to `config.mjs` (Sepolia) or `ANVIL` (local) — no other change needed.

## Money safety

Amounts are integer kobo, serialized as decimal strings end-to-end (`bigint` never crosses
JSON). The UI formats with `web/lib/money-format.ts` (`koboToNaira`) — divide by 100 for
display only, never for accounting.
