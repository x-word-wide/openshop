// OpenShop indexer — a read-only projection of on-chain events (build plan §1: "Postgres
// is an indexer cache only"). For v1 this stores to a replayable JSON ledger; production
// swaps the store for Postgres. The chain is always the source of truth.
//
// Watches every deployed surface (see surfaces.mjs); undeployed contracts (0x0) are
// skipped automatically, so the same scanner runs against Anvil today and against the
// full Sepolia set once deploy gate #1 lands.
import { createPublicClient, http, parseEventLogs, decodeFunctionData } from 'viem';
import { targets } from './surfaces.mjs';
import { createJsonStore, createPostgresStore } from './store.mjs';
import { SEPOLIA_DEPLOY_BLOCK } from '../config.mjs';

const RPC_URL = process.env.RPC_URL ?? 'http://localhost:8545';
const client = createPublicClient({ transport: http(RPC_URL) });

const TARGETS = targets();

// v1 stores to a replayable JSON ledger; `STORE=postgres` + `DATABASE_URL` swaps in the
// Postgres cache (see store.mjs + schema.sql). The chain is always the source of truth.
const store =
  process.env.STORE === 'postgres' ? await createPostgresStore() : createJsonStore();

// Public Base RPCs cap `eth_getLogs` ranges (Base Sepolia's sepolia.base.org allows 200
// blocks). Scan in bounded windows and adapt downward if the RPC rejects a range.
const DEFAULT_LOG_RANGE = Number(process.env.INDEXER_LOG_RANGE ?? 10_000);
const CHECKPOINT_MS = Number(process.env.INDEXER_CHECKPOINT_MS ?? 5_000);

function chain() {
  if (process.env.CHAIN) return process.env.CHAIN.toLowerCase();
  return (process.env.RPC_URL ?? '').includes('sepolia') ? 'sepolia' : 'local';
}

/// First block that can contain events for the active chain. Base Sepolia's canonical
/// deployment starts at SEPOLIA_DEPLOY_BLOCK — scanning from block 0 there is millions of
/// empty blocks. Override with INDEXER_START_BLOCK when needed.
function defaultStartBlock() {
  const raw = process.env.INDEXER_START_BLOCK;
  if (raw !== undefined && raw !== '') {
    const n = BigInt(raw);
    if (n >= 0n) return n;
  }
  return chain() === 'sepolia' ? SEPOLIA_DEPLOY_BLOCK : 0n;
}

/// Pull the RPC's allowed block range out of a range-limit error, if present.
function allowedRangeFromError(err) {
  const msg = String(err?.shortMessage ?? err?.message ?? '');
  const m =
    msg.match(/limited to (?:a )?(\d+)\s*range/i) ??
    msg.match(/exceed maximum block range:?\s*(\d+)/i) ??
    msg.match(/block range[^0-9]*(\d+)/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 ? BigInt(n) : null;
}

/// Replay events for every deployed surface from `fromBlock` to the latest block.
///
/// Guards against a stale ledger: if the chain was reset (e.g. a fresh Anvil with the same
/// chain id), the block at `scannedTo` will have a different hash (or not exist). In that
/// case the ledger is discarded and rebuilt from the deployment block, so projections never
/// mix events from two different chains.
///
/// `eth_getLogs` is queried in bounded windows for all surfaces at once (one request per
/// window). Progress is checkpointed while catching up so a long backfill resumes instead
/// of restarting.
export async function scan(fromBlock = 0n, opts = {}) {
  const c = opts.client ?? client;
  const s = opts.store ?? store;
  const ts = opts.targets ?? TARGETS;
  const startBlock = opts.startBlock ?? defaultStartBlock();
  let range = BigInt(Math.max(1, Math.floor(Number(opts.logRange ?? DEFAULT_LOG_RANGE))));
  const ledger = await s.load();
  if (ledger.scannedTo > 0n && !(await ledgerMatchesChain(ledger, c))) {
    console.log('ledger is from a different chain state — resetting');
    ledger.scannedTo = 0n;
    ledger.events = [];
    ledger.scannedHash = null;
  }
  const floor = fromBlock > startBlock ? fromBlock : startBlock;
  const start = floor > ledger.scannedTo ? floor : ledger.scannedTo + 1n;
  const latest = await c.getBlockNumber();
  if (ts.length === 0 || start > latest) return [];
  const events = [];
  const addresses = ts.map((t) => t.address);
  const byAddress = new Map(ts.map((t) => [t.address.toLowerCase(), t]));
  let lastSave = Date.now();
  async function checkpoint(end) {
    ledger.scannedTo = end;
    try {
      const head = await c.getBlock({ blockNumber: end });
      ledger.scannedHash = head?.hash ?? null;
    } catch {
      ledger.scannedHash = null;
    }
    await s.save(ledger);
    lastSave = Date.now();
  }
  let cursor = start;
  while (cursor <= latest) {
    const upper = cursor + range - 1n;
    const end = upper > latest ? latest : upper;
    let logs;
    try {
      logs = await c.getLogs({ address: addresses, fromBlock: cursor, toBlock: end });
    } catch (err) {
      const allowed = allowedRangeFromError(err);
      if (allowed && allowed < range) {
        range = allowed;
        console.warn(`eth_getLogs range capped by RPC — retrying in ${range}-block windows`);
        continue;
      }
      throw err;
    }
    for (const log of logs) {
      const t = byAddress.get(String(log.address ?? '').toLowerCase());
      if (!t) continue;
      const decoded = parseEventLogs({ abi: t.abi, logs: [log] });
      for (const d of decoded) {
        const extra = await enrich(t, d, c);
        const event = toEvent(t, d, extra);
        events.push(event);
        ledger.events.push(event);
      }
    }
    cursor = end + 1n;
    if (end === latest || Date.now() - lastSave >= CHECKPOINT_MS) {
      await checkpoint(end);
    }
  }
  return events;
}

/// True when the block at `ledger.scannedTo` still exists on the current chain with the
/// same hash. A mismatch (or a missing block) means the chain was reset and the ledger is
/// stale. Legacy ledgers without a recorded hash are trusted (can't verify, don't clobber).
async function ledgerMatchesChain(ledger, c = client) {
  if (!ledger.scannedHash) return true;
  try {
    const block = await c.getBlock({ blockNumber: ledger.scannedTo });
    return block?.hash === ledger.scannedHash;
  } catch {
    return false; // block pruned or chain reset
  }
}

/// Live-watch new events (never resolves — call in a long-running process).
export function watch(onEvent) {
  for (const t of TARGETS) {
    client.watchContractEvent({
      address: t.address,
      abi: t.abi,
      onLogs: (logs) => {
        for (const d of parseEventLogs({ abi: t.abi, logs })) {
          enrich(t, d).then((extra) => onEvent(toEvent(t, d, extra)));
        }
      },
    });
  }
}

// Normalize a decoded log into the ledger's event shape.
function toEvent(t, d, extra = {}) {
  return {
    surface: t.name,
    event: d.eventName,
    args: { ...serialize(d.args), ...extra },
    block: d.blockNumber?.toString(),
    logIndex: d.logIndex?.toString(),
    tx: d.transactionHash,
  };
}

/// Recover event parties from the emitting transaction's calldata. EscrowVault's `Created`
/// event carries only `agreementId`; the tx that emits it is a
/// `createAgreement(buyer, seller, …)` call, so decoding the input yields both parties.
/// Returns extra args to merge (empty when not applicable or undecodable).
async function enrich(t, d, c = client) {
  if (t.name === 'escrow' && d.eventName === 'Created') {
    try {
      const tx = await c.getTransaction({ hash: d.transactionHash });
      const { args } = decodeFunctionData({ abi: t.abi, data: tx.input });
      return { buyer: args[0], seller: args[1] };
    } catch {
      /* e.g. non-createAgreement tx or pruned RPC — leave unattributed */
    }
  }
  return {};
}

/// Query the ledger: filter by surface and/or event name.
export async function query({ surface, event } = {}) {
  const { events } = await store.load();
  return events.filter((e) => (!surface || e.surface === surface) && (!event || e.event === event));
}

// BigInt → string for JSON round-trip.
function serialize(args) {
  const out = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    out[k] = typeof v === 'bigint' ? v.toString() : v;
  }
  return out;
}
