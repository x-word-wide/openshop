// OpenShop agent-discovery registry (build plan §4.9/§4.10, ERC-8004 DRAFT). In-memory
// for the reference; the OpenCode plugin exposes these in-process. Reputation is
// KYC-nullifier-weighted (§4.10): escrow volume × KYC tier, zero for unverified agents.
// One handle maps to one KYC nullifier (Sybil resistance), mirroring the Resolver.

const agents = new Map();

export function registerAgent({ handle, account, kycNullifier, kycTier = 0, capabilities = [] }) {
  agents.set(handle, { handle, account, kycNullifier, kycTier, capabilities, escrowVolumeKobo: 0 });
}

export function getAgent(handle) {
  return agents.get(handle) ?? null;
}

/// Discover by handle substring or capability (the ERC-8004 discovery query).
export function discover(query = '') {
  const q = query.toLowerCase();
  return [...agents.values()].filter(
    (a) =>
      !q ||
      a.handle.toLowerCase().includes(q) ||
      a.capabilities.some((c) => c.toLowerCase().includes(q))
  );
}

/// KYC-nullifier-weighted reputation: `escrowVolumeKobo × kycTier`, 0 for unverified.
export function reputation(handle) {
  const a = agents.get(handle);
  if (!a || a.kycTier === 0) return 0;
  return a.escrowVolumeKobo * a.kycTier;
}

export function recordVolume(handle, amountKobo) {
  const a = agents.get(handle);
  if (a) a.escrowVolumeKobo += amountKobo;
}

export function clear() {
  agents.clear();
}

export default { registerAgent, getAgent, discover, reputation, recordVolume, clear };
