// Anchor → KYCRegistry bridge.
//
// Anchor already does BVN KYC (TIER_2) as part of wallet provisioning. This module
// bridges Anchor's verdict to the on-chain KYCRegistry so Nigerian users get KYC
// without a separate provider integration.
//
// Flow:
//   1. Anchor webhook fires: customer.identification.approved (customerId in payload)
//   2. Bridge re-fetches customer from Anchor (authoritative — webhook is a trigger, not proof)
//   3. Extracts BVN from customer record
//   4. Derives nullifier = keccak256("bvn:" + bvn) — BVN never touches the chain
//   5. Calls setKyc(nullifier, tier=2, countryCode="NG") + linkAccount(account, nullifier)
//
// The webhook receiver (services/webhook/receive.mjs) dispatches onKycStatus events here.
// The chain adapter is the same interface as services/kyc/http.mjs (setKyc, linkAccount).
//
// Env: none required (deps injected). Production wiring uses the same KYC_REGISTRY +
// KYC_VERIFIER_PRIVATE_KEY as the KYC verifier server.

import { keccak256, encodePacked } from 'viem';

// --------------------------------------------------------------------------- nullifier derivation

/// Derive a nullifier from a BVN. The BVN never touches the chain — only its hash.
/// Pattern: keccak256(encodePacked(['string'], ['bvn:' + bvn]))
export function deriveBvnNullifier(bvn) {
  if (typeof bvn !== 'string' || !/^\d{11}$/.test(bvn)) {
    throw new Error(`invalid BVN (expected 11 digits): ${bvn}`);
  }
  return keccak256(encodePacked(['string'], [`bvn:${bvn}`]));
}

// --------------------------------------------------------------------------- BVN extraction

/// Extract BVN from an Anchor customer object. Anchor's verification payload nests the
/// BVN under `data.attributes.verification.level2.bvn` (matching the verifyCustomer call
/// structure). We check a few paths defensively since the API shape may vary.
export function extractBvn(customer) {
  const attrs = customer?.data?.attributes ?? {};
  const verification = attrs.verification ?? {};
  const level2 = verification.level2 ?? {};
  // Try the nested path first, then fall back to top-level attributes.
  return level2.bvn ?? attrs.bvn ?? verification.bvn ?? null;
}

// --------------------------------------------------------------------------- tier mapping

/// Anchor TIER_2 → on-chain tier 2. Anchor only has TIER_2 (BVN) and TIER_3 (BVN + NIN +
/// document). We map TIER_2 → 2, TIER_3 → 3, anything else → 1 (basic).
export function mapAnchorTier(anchorTier) {
  if (anchorTier === 'TIER_3') return 3;
  if (anchorTier === 'TIER_2') return 2;
  return 1;
}

// --------------------------------------------------------------------------- core bridge logic

/// Process an Anchor KYC verdict and write to the on-chain registry.
///
/// @param {object} opts
/// @param {string} opts.customerId — Anchor customer ID (from webhook payload)
/// @param {string} [opts.account] — smart account address to link (optional; if omitted,
///   only setKyc is called, no linkAccount)
/// @param {object} opts.anchorClient — Anchor API client (must have getCustomer)
/// @param {object} opts.chain — chain adapter (must have setKyc, linkAccount)
/// @param {string} [opts.countryCode] — ISO 3166-1 alpha-2 (default "NG")
/// @returns {object} result summary
export async function processKycVerdict({
  customerId,
  account,
  anchorClient,
  chain,
  countryCode = 'NG',
}) {
  if (!customerId) throw new Error('customerId required');
  if (!anchorClient?.getCustomer) throw new Error('anchorClient.getCustomer required');
  if (!chain?.setKyc) throw new Error('chain.setKyc required');

  // 1. Re-fetch customer from Anchor (authoritative — webhook is a trigger, not proof).
  const customer = await anchorClient.getCustomer(customerId);
  const attrs = customer?.data?.attributes ?? {};
  const verification = attrs.verification ?? {};
  const status = verification.status ?? 'unverified';

  if (status !== 'approved') {
    return { skipped: true, reason: `verification status is "${status}", not "approved"` };
  }

  // 2. Extract BVN.
  const bvn = extractBvn(customer);
  if (!bvn) {
    return { skipped: true, reason: 'no BVN found in customer record' };
  }

  // 3. Derive nullifier (BVN never touches the chain).
  const nullifier = deriveBvnNullifier(bvn);

  // 4. Map tier (Anchor TIER_2 → on-chain tier 2).
  const tier = mapAnchorTier(verification.level ?? 'TIER_2');

  // 5. Write to chain.
  const countryBytes = `0x${Buffer.from(countryCode, 'utf8').toString('hex')}`;
  const setResult = await chain.setKyc({ nullifier, tier, countryCode: countryBytes });

  let linkResult = null;
  if (account && chain.linkAccount) {
    linkResult = await chain.linkAccount({ account, nullifier });
  }

  return {
    skipped: false,
    customerId,
    nullifier,
    tier,
    countryCode,
    account: account ?? null,
    setKyc: setResult,
    linkAccount: linkResult,
  };
}

// --------------------------------------------------------------------------- webhook handler

/// Handler for the webhook receiver's onKycStatus callback.
/// Wire this into services/webhook/receive.mjs's startServer handlers.
///
/// @param {object} opts — same as processKycVerdict, plus:
/// @param {function} opts.onResult — called with the result object (for logging/monitoring)
export function makeKycWebhookHandler(opts) {
  const { onResult, ...bridgeOpts } = opts;

  return async function onKycStatus(event) {
    const { status, payload } = event;
    const customerId = payload?.data?.attributes?.customerId ?? payload?.data?.id;

    if (status !== 'approved') {
      const result = { skipped: true, reason: `webhook status is "${status}"` };
      onResult?.(result);
      return result;
    }

    try {
      const result = await processKycVerdict({ customerId, anchorClient: opts.anchorClient, chain: opts.chain, ...bridgeOpts });
      onResult?.(result);
      return result;
    } catch (err) {
      const result = { skipped: true, error: err.message };
      onResult?.(result);
      return result;
    }
  };
}

export default { deriveBvnNullifier, extractBvn, mapAnchorTier, processKycVerdict, makeKycWebhookHandler };
