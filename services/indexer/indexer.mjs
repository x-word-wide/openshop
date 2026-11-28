// OpenShop indexer — a read-only projection of on-chain events (build plan §1: "Postgres
// is an indexer cache only"). For v1 this stores to a replayable JSON ledger; production
// swaps the store for Postgres. The chain is always the source of truth.
import { createPublicClient, http, parseEventLogs } from 'viem';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const escrowAbi = JSON.parse(readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'EscrowVault.json'), 'utf8'));
const foodbarnAbi = JSON.parse(readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'FoodBarnVault.json'), 'utf8'));

const RPC_URL = process.env.RPC_URL ?? 'http://localhost:8545';
const env = (k, d) => process.env[k] ?? d;
const CONTRACTS = {
  escrow: env('ESCROW', '0x5FbDB2315678afecb367f032d93F642f64180aa3'),
  foodbarn: env('FOODBARN', '0x5FC8d32690cc91D4c39d9d3abcBD16989F875707'),
};

const LEDGER = join(__dirname, 'ledger.json');
const client = createPublicClient({ transport: http(RPC_URL) });

const TARGETS = [
  { name: 'escrow', address: CONTRACTS.escrow, abi: escrowAbi },
  { name: 'foodbarn', address: CONTRACTS.foodbarn, abi: foodbarnAbi },
];

function load() {
  if (!existsSync(LEDGER)) return { scannedTo: 0n, events: [] };
  const l = JSON.parse(readFileSync(LEDGER, 'utf8'));
  return { scannedTo: BigInt(l.scannedTo), events: l.events };
}

function save(ledger) {
  mkdirSync(dirname(LEDGER), { recursive: true });
  writeFileSync(LEDGER, JSON.stringify({ scannedTo: ledger.scannedTo.toString(), events: ledger.events }, null, 2));
}

/// Replay events for both contracts from `fromBlock` to the latest block.
export async function scan(fromBlock = 0n) {
  const ledger = load();
  const start = fromBlock > ledger.scannedTo ? fromBlock : ledger.scannedTo + 1n;
  const latest = await client.getBlockNumber();
  const events = [];
  for (const t of TARGETS) {
    const logs = await client.getLogs({ address: t.address, fromBlock: start, toBlock: latest });
    const decoded = parseEventLogs({ abi: t.abi, logs });
    for (const d of decoded) {
      events.push({ surface: t.name, event: d.eventName, args: serialize(d.args), block: d.blockNumber?.toString(), tx: d.transactionHash });
    }
  }
  ledger.scannedTo = latest;
  ledger.events.push(...events);
  save(ledger);
  return events;
}

/// Live-watch new events (never resolves — call in a long-running process).
export function watch(onEvent) {
  for (const t of TARGETS) {
    client.watchContractEvent({
      address: t.address,
      abi: t.abi,
      onLogs: (logs) => {
        for (const d of parseEventLogs({ abi: t.abi, logs })) {
          onEvent({ surface: t.name, event: d.eventName, args: serialize(d.args), block: d.blockNumber?.toString(), tx: d.transactionHash });
        }
      },
    });
  }
}

/// Query the ledger: filter by surface and/or event name.
export function query({ surface, event } = {}) {
  const { events } = load();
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
