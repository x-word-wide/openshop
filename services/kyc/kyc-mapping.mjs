// KYC mapping store — links Anchor customerId → smart account address.
//
// When a user initiates KYC (during wallet provisioning), we record the mapping so that
// when Anchor's webhook fires with the customerId, we know which smart account to link.
//
// Storage: in-memory Map (single-instance by design; swap for Redis in production).
// TTL: 30 days (enough time for Anchor to process the KYC verdict).

const MAPPING_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function createKycMappingStore({ now = () => Date.now() } = {}) {
  const mappings = new Map(); // customerId -> { account, createdAt, expiresAt }

  function sweep() {
    const t = now();
    for (const [k, v] of mappings) {
      if (v.expiresAt <= t) mappings.delete(k);
    }
  }

  return {
    now,
    sweep,

    /// Register a mapping from Anchor customerId → smart account address.
    /// Called when the user initiates KYC (during wallet provisioning).
    register(customerId, account) {
      if (!customerId || !account) throw new Error('customerId and account required');
      const createdAt = now();
      mappings.set(customerId, { account, createdAt, expiresAt: createdAt + MAPPING_TTL_MS });
      return { customerId, account, expiresAt: createdAt + MAPPING_TTL_MS };
    },

    /// Look up the smart account for a given customerId.
    /// Returns null if not found or expired.
    lookup(customerId) {
      sweep();
      const entry = mappings.get(customerId);
      if (!entry) return null;
      if (entry.expiresAt <= now()) {
        mappings.delete(customerId);
        return null;
      }
      return entry.account;
    },

    /// Remove a mapping (e.g., after successful KYC write).
    remove(customerId) {
      return mappings.delete(customerId);
    },

    /// List all active mappings (for debugging/monitoring).
    list() {
      sweep();
      return Array.from(mappings.entries()).map(([customerId, entry]) => ({
        customerId,
        account: entry.account,
        expiresAt: entry.expiresAt,
      }));
    },
  };
}

export default { createKycMappingStore };
