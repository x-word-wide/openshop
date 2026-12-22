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

const RPC_URL = process.env.RPC_URL ?? 'http://localhost:8545';
const client = createPublicClient({ transport: http(RPC_URL) });

const TARGETS = targets();

// v1 stores to a replayable JSON ledger; `STORE=postgres` + `DATABASE_URL` swaps in the
// Postgres cache (see store.mjs + schema.sql). The chain is always the source of truth.
const store =
  process.env.STORE === 'postgres' ? await createPostgresStore() : createJsonStore();

/// Replay events for every deployed surface from `fromBlock` to the latest block.
///
/// Guards against a stale ledger: if the chain was reset (e.g. a fresh Anvil with the same
/// chain id), the block at `scannedTo` will have a different hash (or not exist). In that
/// case the ledger is discarded and rebuilt from genesis, so projections never mix events
/// from two different chains.
export async function scan(fromBlock = 0n) {
  const ledger = await store.load();
  if (ledger.scannedTo > 0n && !(await ledgerMatchesChain(ledger))) {
    console.log('ledger is from a different chain state — resetting');
    ledger.scannedTo = 0n;
    ledger.events = [];
  }
  const start = fromBlock > ledger.scannedTo ? fromBlock : ledger.scannedTo + 1n;
  const latest = await client.getBlockNumber();
  const events = [];
  for (const t of TARGETS) {
    const logs = await client.getLogs({ address: t.address, fromBlock: start, toBlock: latest });
    const decoded = parseEventLogs({ abi: t.abi, logs });
    for (const d of decoded) {
      const extra = await enrich(t, d);
      events.push(toEvent(t, d, extra));
    }
  }
  ledger.scannedTo = latest;
  ledger.events.push(...events);
  // Record the hash of the block we scanned up to, so a later scan can detect a chain
  // reset (see ledgerMatchesChain). Best-effort: a failed read just means no guard next run.
  try {
    const head = await client.getBlock({ blockNumber: latest });
    ledger.scannedHash = head?.hash ?? null;
  } catch {
    ledger.scannedHash = null;
  }
  await store.save(ledger);
  return events;
}

/// True when the block at `ledger.scannedTo` still exists on the current chain with the
/// same hash. A mismatch (or a missing block) means the chain was reset and the ledger is
/// stale. Legacy ledgers without a recorded hash are trusted (can't verify, don't clobber).
async function ledgerMatchesChain(ledger) {
  if (!ledger.scannedHash) return true;
  try {
    const block = await client.getBlock({ blockNumber: ledger.scannedTo });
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
async function enrich(t, d) {
  if (t.name === 'escrow' && d.eventName === 'Created') {
    try {
      const tx = await client.getTransaction({ hash: d.transactionHash });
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
