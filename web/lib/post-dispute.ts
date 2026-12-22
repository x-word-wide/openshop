// Post-completion dispute ruling reader (BuyChat 3.0 plan P2 §7).
//
// The ruling (0 = uphold, 1 = malicious, 2 = inconclusive) is NOT stored in readable
// contract state — `resolvePostCompletionDispute` sets `postDisputed = false` and only
// emits `PostDisputeResolved(agreementId, ruling, raiser)`. Inferring it from
// `holdbackForfeited` misreports rulings 1 and 2, so we read the event instead.
//
// Pure decode helper + a chain-read wrapper. Money-free; returns null when the dispute
// was never resolved (no event found).

import { decodeEventLog, getEventSelector, keccak256, toHex, type Hex } from "viem";
import { escrowAbi, CONTRACTS } from "@/lib/contracts";

export type PostRuling = 0 | 1 | 2;

// topic0 for PostDisputeResolved(bytes32,uint8,address) — computed from the canonical
// signature so we never depend on ABI-array narrowing quirks.
const POST_DISPUTE_RESOLVED_TOPIC = keccak256(
  toHex("PostDisputeResolved(bytes32,uint8,address)"),
);

// Sanity check against the ABI-derived selector (throws at module load if they diverge).
const _abiTopic = getEventSelector(
  escrowAbi.find(
    (e): e is Extract<typeof e, { type: "event"; name: "PostDisputeResolved" }> =>
      e.type === "event" && e.name === "PostDisputeResolved",
  )!,
);
if (_abiTopic !== POST_DISPUTE_RESOLVED_TOPIC) {
  throw new Error("PostDisputeResolved topic mismatch");
}

/// Decode a `PostDisputeResolved` log into its ruling, or null if it isn't one.
export function decodePostDisputeRuling(log: {
  topics: readonly Hex[];
  data: Hex;
}): PostRuling | null {
  try {
    const decoded = decodeEventLog({
      abi: escrowAbi,
      data: log.data,
      topics: log.topics as [Hex, ...Hex[]],
    });
    if (decoded.eventName !== "PostDisputeResolved") return null;
    const ruling = (decoded.args as unknown as { ruling: number }).ruling;
    return ruling === 0 || ruling === 1 || ruling === 2 ? (ruling as PostRuling) : null;
  } catch {
    return null;
  }
}

/// Read the post-completion ruling for an agreement from the chain. Returns null when
/// the dispute was never resolved (or the log can't be read). Scans a bounded window
/// back from the latest block, filtered to the PostDisputeResolved topic.
export async function readPostDisputeRuling(
  publicClient: {
    getLogs: (args: {
      address: Hex;
      topics?: readonly (Hex | null)[];
      fromBlock: bigint;
      toBlock: "latest";
    }) => Promise<{ topics: readonly Hex[]; data: Hex }[]>;
    getBlockNumber: () => Promise<bigint>;
  },
  agreementId: Hex,
  lookbackBlocks = 200_000n,
): Promise<PostRuling | null> {
  try {
    const latest = await publicClient.getBlockNumber();
    const from = latest > lookbackBlocks ? latest - lookbackBlocks : 0n;
    const logs = await publicClient.getLogs({
      address: CONTRACTS.escrow,
      topics: [POST_DISPUTE_RESOLVED_TOPIC, agreementId.toLowerCase() as Hex],
      fromBlock: from,
      toBlock: "latest",
    });
    // Newest resolution wins (a deal can only resolve a post-completion dispute once).
    for (let i = logs.length - 1; i >= 0; i--) {
      const ruling = decodePostDisputeRuling(logs[i]);
      if (ruling !== null) return ruling;
    }
    return null;
  } catch {
    return null;
  }
}