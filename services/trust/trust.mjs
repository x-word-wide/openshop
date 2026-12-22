// OpenShop trust engine — off-chain behavioral scoring from indexer events.
// Pure core: no I/O, no network, trivially testable. Consumes the same normalized
// event shape as the indexer ({ surface, event, args, block, tx }).
//
// Design (BuyChat 3.0 plan P1 §3):
//   - Multi-dimensional: completion rate, dispute rate, responsiveness, volume.
//   - Simple EMA smoothing across a party's deals in chronological order — no signal bus.
//   - Scores are 0–100 integers; higher is better.
//   - Trust is a read-only display + gate check. It never moves money and never
//     replaces the on-chain ReputationStake bond.
//
// Money rule: integer kobo only (amounts are never used in scoring — only counts).

/// Dimension weights (must sum to 1).
export const WEIGHTS = {
  completion: 0.4,
  disputes: 0.3,
  responsiveness: 0.2,
  volume: 0.1,
};

/// EMA smoothing factor for per-deal scores (0–1). Higher = more weight on recent deals.
export const EMA_ALPHA = 0.3;

/// Gate thresholds.
export const GATES = {
  instantCheckoutMinScore: 70,
  instantCheckoutMinDeals: 5,
  // Deposit multiplier bands: [minScore, multiplierBps]. multiplierBps 10000 = 1.0x.
  depositBands: [
    { minScore: 80, multiplierBps: 0 },      // trusted: no deposit
    { minScore: 60, multiplierBps: 5000 },   // 0.5x deposit
    { minScore: 0, multiplierBps: 10000 },   // 1.0x deposit
  ],
};

const lower = (a) => (typeof a === 'string' ? a.toLowerCase() : null);

/// Build agreementId → [buyer, seller] from Created events (calldata-decoded parties).
function buildPartyMap(events) {
  const parties = {};
  for (const e of events) {
    if (e.surface !== 'escrow' || e.event !== 'Created') continue;
    if (e.args?.buyer || e.args?.seller) {
      parties[e.args.agreementId] = [lower(e.args.buyer), lower(e.args.seller)];
    }
  }
  return parties;
}

/// Which party (if any) an escrow event is attributable to, from the party's perspective.
/// Returns 'buyer' | 'seller' | null.
function roleOf(e, parties, address) {
  if (e.surface !== 'escrow') return null;
  const p = parties[e.args?.agreementId];
  if (!p) return null;
  const a = lower(address);
  if (p[0] && a === p[0]) return 'buyer';
  if (p[1] && a === p[1]) return 'seller';
  return null;
}

/// Aggregate one party's escrow history into per-deal records.
/// A "deal" is an agreement the party participated in. Each deal gets:
///   { id, role, outcome: 'settled'|'refunded'|'disputed'|'open', disputed: bool,
///     disputeResolutionSec: number|null, disputeWon: bool|null,
///     milestonesReleased: number }
///
/// Outcome semantics (role-relative):
///   - 'settled'  — this party's side won / the deal completed in their favor.
///   - 'refunded' — this party lost (buyer won a dispute, or funds returned).
///   - 'disputed' — a dispute was raised but not (yet) resolved.
///   - 'open'     — in progress, no dispute.
///
/// A deal is 'settled' when either (a) all released milestones are done with no
/// dispute (clean completion — we count a release as completion since the total
/// milestone count isn't in the event stream), or (b) a dispute resolved in this
/// party's favor, or (c) the holdback released (post-completion window elapsed).
export function dealsFor(events, address, role = 'seller') {
  const parties = buildPartyMap(events);
  const a = lower(address);
  const deals = {}; // agreementId → record

  const ensure = (id) => {
    if (!deals[id]) {
      deals[id] = {
        id,
        role: null,
        outcome: 'open',
        disputed: false,
        disputeResolutionSec: null,
        disputeWon: null,
        milestonesReleased: 0,
        block: null,
      };
    }
    return deals[id];
  };

  for (const e of events) {
    const r = roleOf(e, parties, a);
    if (!r) continue;
    if (r !== role) continue; // score each side separately
    const id = e.args?.agreementId;
    if (!id) continue;
    const d = ensure(id);
    d.role = r;
    if (d.block == null) d.block = Number(e.block ?? 0);

    switch (e.event) {
      case 'Funded':
        // Deal is live.
        break;
      case 'MilestoneReleased': {
        // A milestone release is a completion signal: the buyer confirmed delivery
        // (or the auto-release window lapsed). Count it; a release with no dispute
        // means the deal is progressing/completing cleanly.
        d.milestonesReleased += 1;
        if (!d.disputed && d.outcome === 'open') {
          d.outcome = 'settled'; // clean completion so far
        }
        break;
      }
      case 'Disputed':
        d.disputed = true;
        d.outcome = 'disputed';
        d._disputeBlock = Number(e.block ?? 0);
        break;
      case 'Resolved': {
        // Outcome is role-relative: "settled" = this party's side won, "refunded" = lost.
        // Seller wins when !buyerWins; buyer wins when buyerWins.
        const partyWon = r === 'seller' ? !e.args?.buyerWins : Boolean(e.args?.buyerWins);
        d.outcome = partyWon ? 'settled' : 'refunded';
        const resBlock = Number(e.block ?? 0);
        if (d._disputeBlock != null) {
          d.disputeResolutionSec = Math.max(0, (resBlock - d._disputeBlock) * 12); // ~12s/block on Base
        }
        d.disputeWon = partyWon;
        break;
      }
      case 'HoldbackReleased':
        // Post-completion holdback released to the seller — deal fully completed
        // (post-completion window elapsed without a dispute). Counts as a completed
        // deal for both parties.
        if (d.outcome !== 'refunded') d.outcome = 'settled';
        break;
      default:
        break;
    }
  }

  return Object.values(deals).sort((x, y) => (x.block ?? 0) - (y.block ?? 0));
}

/// Map a single deal outcome to a 0–100 score (higher = better for this party).
function dealScore(deal) {
  switch (deal.outcome) {
    case 'settled':
      return deal.disputed ? 70 : 100; // settled cleanly vs. settled after a dispute
    case 'refunded':
      return deal.disputed ? 20 : 40; // lost the deal
    case 'disputed':
      return 50; // unresolved — neutral
    default:
      return 50; // open — neutral
  }
}

/// EMA-smoothed score across deals in chronological order. Returns 0–100 integer.
/// No deals → 50 (neutral prior: new addresses aren't punished).
export function smoothScore(deals) {
  if (deals.length === 0) return 50;
  let ema = 50; // neutral prior
  for (const d of deals) {
    const raw = dealScore(d);
    ema = EMA_ALPHA * raw + (1 - EMA_ALPHA) * ema;
  }
  return Math.round(ema);
}

/// Completion rate 0–100: resolved deals that ended in this party's favor / all resolved.
/// Unresolved (open/disputed) deals are excluded from the denominator.
export function completionRate(deals) {
  const resolved = deals.filter((d) => d.outcome === 'settled' || d.outcome === 'refunded');
  if (resolved.length === 0) return 50; // neutral prior
  const favorable = resolved.filter((d) => d.outcome === 'settled').length;
  return Math.round((favorable / resolved.length) * 100);
}

/// Dispute rate 0–100 (higher = fewer disputes): 100 - (disputed / total * 100).
export function disputeRate(deals) {
  if (deals.length === 0) return 50;
  const disputed = deals.filter((d) => d.disputed).length;
  return Math.round(100 - (disputed / deals.length) * 100);
}

/// Responsiveness 0–100 from median dispute resolution time.
/// Median 0 blocks → 100; median ≥ 600 blocks (~2h on Base) → 0. Linear in between.
/// No disputes → 50 (neutral prior).
export function responsiveness(deals) {
  const times = deals
    .filter((d) => d.disputeResolutionSec != null)
    .map((d) => d.disputeResolutionSec)
    .sort((a, b) => a - b);
  if (times.length === 0) return 50;
  const median = times[Math.floor(times.length / 2)];
  const medianBlocks = median / 12;
  const score = Math.round(100 - (medianBlocks / 600) * 100);
  return Math.max(0, Math.min(100, score));
}

/// Volume 0–100: log-scaled experience. No deals → 50 (neutral prior, same as the
/// other dimensions — a new address is neither trusted nor punished). 1 deal → ~65,
/// 10 → ~83, 100 → ~100 (capped).
export function volumeScore(deals) {
  const n = deals.length;
  if (n === 0) return 50; // neutral prior
  const score = Math.round(50 + (Math.log(n) / Math.log(100)) * 50);
  return Math.max(0, Math.min(100, score));
}

/// Compute the full trust profile for one address + role. Pure.
/// @param {Array} events — normalized indexer events
/// @param {string} address — the party to score
/// @param {'buyer'|'seller'} role — which side to score (default 'seller')
export function computeTrust(events, address, role = 'seller') {
  const deals = dealsFor(events, address, role);
  const completion = completionRate(deals);
  const disputes = disputeRate(deals);
  const responsivenessScore = responsiveness(deals);
  const volume = volumeScore(deals);
  const smoothed = smoothScore(deals);

  // Overall = weighted blend of dimensions (all 0–100).
  const overall = Math.round(
    WEIGHTS.completion * completion +
      WEIGHTS.disputes * disputes +
      WEIGHTS.responsiveness * responsivenessScore +
      WEIGHTS.volume * volume,
  );

  return {
    address: lower(address),
    role,
    overall: Math.max(0, Math.min(100, overall)),
    dimensions: {
      completion,
      disputes,
      responsiveness: responsivenessScore,
      volume,
    },
    smoothed,
    deals: deals.length,
    disputedDeals: deals.filter((d) => d.disputed).length,
    settledDeals: deals.filter((d) => d.outcome === 'settled').length,
    refundedDeals: deals.filter((d) => d.outcome === 'refunded').length,
  };
}

/// Trust gates — read-only checks derived from the profile.
/// @returns {{ instantCheckout: boolean, depositMultiplierBps: number, reason: string }}
export function trustGates(profile) {
  const { overall, deals } = profile;

  // Instant checkout eligibility.
  const instantCheckout =
    overall >= GATES.instantCheckoutMinScore && deals >= GATES.instantCheckoutMinDeals;

  // Deposit multiplier from bands.
  let depositMultiplierBps = GATES.depositBands[GATES.depositBands.length - 1].multiplierBps;
  for (const band of GATES.depositBands) {
    if (overall >= band.minScore) {
      depositMultiplierBps = band.multiplierBps;
      break;
    }
  }

  let reason;
  if (instantCheckout) {
    reason = 'Trusted — instant checkout eligible.';
  } else if (deals < GATES.instantCheckoutMinDeals) {
    reason = `Needs ${GATES.instantCheckoutMinDeals - deals} more settled deal(s) for instant checkout.`;
  } else {
    reason = `Score ${overall} below the ${GATES.instantCheckoutMinScore} threshold for instant checkout.`;
  }

  return { instantCheckout, depositMultiplierBps, reason };
}

/// Compute trust for every address seen in the events (both roles). Returns a map
/// address(lower) → { buyer: profile|null, seller: profile|null }.
export function computeAllTrust(events) {
  const parties = buildPartyMap(events);
  const addresses = new Set();
  for (const [, [buyer, seller]] of Object.entries(parties)) {
    if (buyer) addresses.add(buyer);
    if (seller) addresses.add(seller);
  }
  const out = {};
  for (const a of addresses) {
    out[a] = {
      buyer: computeTrust(events, a, 'buyer'),
      seller: computeTrust(events, a, 'seller'),
    };
  }
  return out;
}

export default { computeTrust, computeAllTrust, trustGates, dealsFor, smoothScore };
