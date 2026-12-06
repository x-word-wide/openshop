// OpenShop rail adapter registry (build plan §4.8). Lists every known `RailAdapter`
// and implements the country routing rule in one pure, deterministic, testable helper.
//
// Routing rule (§4.8): when both parties hold a matching `countryCode` badge AND a
// local adapter supports the needed asset → that local rail. Otherwise settle in USDC.
// Rail choice is recorded in the Agreement and pinned at creation, so `resolveRail`
// must stay pure — no env reads, no I/O, no mutation.
//
// The concrete adapter clients live next door:
//   - NG_ANCHOR   → ../anchor/anchor-client.mjs   (fiat-holding, NUBAN wallets)
//   - NG_PAYSTACK → ../paystack/paystack-client.mjs (card rail)
//   - GH_XXX      → ./gh.mjs  (scaffold — licensed Ghanaian PSP not yet wired)
//   - KE_XXX      → ./ke.mjs  (scaffold — licensed Kenyan PSP not yet wired)

/// Every known adapter. `supportedAssets` are currency codes (minor units: NGN kobo,
/// GHS pesewas, KES cents). `kind` distinguishes fiat-holding vs card vs scaffold.
export const ADAPTERS = [
  { railId: 'NG_ANCHOR', countryCode: 'NG', supportedAssets: ['NGN'], kind: 'fiat-holding' },
  { railId: 'NG_PAYSTACK', countryCode: 'NG', supportedAssets: ['NGN'], kind: 'card' },
  { railId: 'GH_XXX', countryCode: 'GH', supportedAssets: ['GHS'], kind: 'scaffold' },
  { railId: 'KE_XXX', countryCode: 'KE', supportedAssets: ['KES'], kind: 'scaffold' },
];

/// Launch/default rail context (Nigeria). The cross-border fallback settles in USDC
/// but stays pinned to this default so downstream code always has a concrete rail id.
export const DEFAULT_RAIL_ID = 'NG_ANCHOR';

/// Cross-border settlement currency — used when no local rail matches (plan §4.8).
export const USDC_ASSET = 'USDC';

/// Look up an adapter descriptor by railId (case-insensitive), or null.
export function getAdapter(railId) {
  const id = typeof railId === 'string' ? railId.trim().toUpperCase() : '';
  return ADAPTERS.find((a) => a.railId === id) ?? null;
}

/// Adapters whose countryCode matches (case-insensitive).
export function localAdapters(countryCode) {
  const cc = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  return ADAPTERS.filter((a) => a.countryCode === cc);
}

/// Normalise an asset code or list of asset codes into an uppercase string[].
function normalizeAssets(assets) {
  const list = Array.isArray(assets) ? assets : assets ? [assets] : [];
  return list
    .map((a) => (typeof a === 'string' ? a.trim().toUpperCase() : ''))
    .filter(Boolean);
}

/// The routing rule (§4.8). Given the matching `countryCode` badge both parties hold
/// and the asset(s) the deal needs, pick the local rail; otherwise fall back to USDC.
///
/// Returns:
///   { railId, countryCode, asset, local }  — `local: true` when a matching-country
///   adapter supports the asset, else the USDC fallback (`local: false`).
export function resolveRail(countryCode, assets = []) {
  const cc = typeof countryCode === 'string' ? countryCode.trim().toUpperCase() : '';
  const wanted = normalizeAssets(assets);

  if (cc) {
    // Prefer a fiat-holding rail before a card rail for the same country (§4.8).
    const candidates = localAdapters(cc).sort(
      (a, b) => (a.kind === 'fiat-holding' ? -1 : 1) - (b.kind === 'fiat-holding' ? -1 : 1),
    );
    for (const adapter of candidates) {
      const offer = wanted.length ? wanted : adapter.supportedAssets;
      const asset = offer.find((a) => adapter.supportedAssets.includes(a));
      if (asset) {
        return { railId: adapter.railId, countryCode: adapter.countryCode, asset, local: true };
      }
    }
  }

  // No matching local rail (no badge, unknown country, or unsupported asset) → USDC.
  return {
    railId: DEFAULT_RAIL_ID,
    countryCode: 'NG',
    asset: USDC_ASSET,
    local: false,
  };
}

export default { ADAPTERS, DEFAULT_RAIL_ID, USDC_ASSET, getAdapter, localAdapters, resolveRail };
