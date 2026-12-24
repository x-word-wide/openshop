// OpenShop wallet projection — a pure, deterministic replay of the indexer's raw events
// into (a) per-address FoodBarn NGN balances and (b) a time-ordered activity feed.
//
// The chain is the source of truth; this module only *reads* a normalized event list and
// derives a view. It has no I/O and no network, so it is trivially testable and can be
// pointed at either the JSON ledger (`ledger.json`) or a live Postgres store later.
//
// Normalized event shape (see indexer.mjs): { surface, event, args, block, tx }.
// `args` values are already BigInt-serialized strings; block is a decimal string.

const bi = (v) => BigInt(v ?? 0);
const s = (v) => v.toString();
const lower = (a) => (typeof a === 'string' ? a.toLowerCase() : null);

// Events that carry no money/activity signal — filtered from the feed.
const NOISE = new Set([
  'RoleGranted',
  'RoleRevoked',
  'RoleAdminChanged',
  'OwnershipTransferred',
  'Initialized',
]);

// Human label + headline kobo amount for each event we surface in the feed.
const LABELS = {
  escrow: {
    Created: { label: 'Agreement created', amount: (a) => a.fundedAmount },
    Funded: { label: 'Escrow funded', amount: (a) => a.amount },
    MilestoneReleased: { label: 'Milestone released', amount: (a) => a.amount },
    Disputed: { label: 'Dispute raised', amount: () => null },
    Resolved: { label: 'Dispute resolved', amount: () => null },
    RefundDue: { label: 'Refund due to buyer', amount: (a) => a.amount },
    RefundClaimed: { label: 'Refund claimed', amount: (a) => a.amount },
    Cancelled: { label: 'Unfunded agreement cancelled', amount: () => null },
    HoldbackReleased: { label: 'Holdback released', amount: (a) => a.amount },
    PostDisputeRaised: { label: 'Post-completion dispute raised', amount: () => null },
    PostDisputeResolved: { label: 'Post-completion dispute resolved', amount: () => null },
  },
  foodbarn: {
    Funded: { label: 'Food wallet funded', amount: (a) => a.amount },
    FoodOnlyMinted: { label: 'Food-only credit minted', amount: (a) => a.amount },
    BoxesMarked: { label: 'Boxes marked', amount: (a) => a.amount },
    Dispatched: { label: 'Food dispatched', amount: (a) => a.food },
    Refunded: { label: 'Wallet refunded', amount: (a) => a.amount },
    PotContributed: { label: 'Group pot contribution', amount: (a) => a.amount },
    UnitUnlocked: { label: 'Group unit unlocked', amount: () => null },
    UnitDispatched: { label: 'Group unit dispatched', amount: (a) => a.unitTarget },
  },
  mirror: {
    AttestedAndCredited: { label: 'Fiat attested & credited', amount: (a) => a.amountKobo },
  },
  kyc: {
    KycSet: { label: 'KYC tier set', amount: () => null },
    AccountLinked: { label: 'Account linked to KYC', amount: () => null },
  },
  resolver: {
    HandleMinted: { label: '@handle minted', amount: () => null },
    ContentHashSet: { label: 'Storefront updated', amount: () => null },
  },
  config: {
    ParamSet: { label: 'Protocol param set', amount: () => null },
  },
  policy: {
    KeyGranted: { label: 'Agent session key granted', amount: () => null },
    KeyRevoked: { label: 'Agent session key revoked', amount: () => null },
    AllowedContractsSet: { label: 'Agent allow-list set', amount: () => null },
    PrincipalFrozen: { label: 'Principal frozen', amount: () => null },
  },
  slotTrade: {
    SlotListed: { label: 'Slot listed', amount: (a) => a.askPrice },
    SlotBid: { label: 'Slot bid', amount: (a) => a.bid },
    SlotAccepted: { label: 'Slot accepted', amount: (a) => a.bid },
    SlotDeclined: { label: 'Slot declined', amount: () => null },
    SlotFrozen: { label: 'Slot frozen', amount: () => null },
    Credited: { label: 'Slot credit', amount: (a) => a.amount },
  },
  hubRedemption: {
    RedemptionCommitted: { label: 'Redemption committed', amount: () => null },
    RedemptionRedeemed: { label: 'Redemption redeemed', amount: () => null },
    RedemptionLocked: { label: 'Redemption locked', amount: () => null },
  },
  circle: {
    Joined: { label: 'Circle joined', amount: () => null },
    Contributed: { label: 'Contribution made', amount: () => null },
    Settled: { label: 'Circle settled', amount: (a) => a.pot },
  },
  rental: {
    BookingCreated: { label: 'Booking created', amount: () => null },
    BookingApproved: { label: 'Booking approved', amount: () => null },
    BookingRejected: { label: 'Booking rejected', amount: () => null },
    BookingFunded: { label: 'Booking funded', amount: (a) => a.fundedAmount },
    PickedUp: { label: 'Picked up', amount: () => null },
    Returned: { label: 'Returned', amount: () => null },
    Inspected: { label: 'Inspected', amount: () => null },
    Disputed: { label: 'Dispute raised', amount: () => null },
    Resolved: { label: 'Dispute resolved', amount: () => null },
  },
  swap: {
    SwapCreated: { label: 'Swap created', amount: () => null },
    SwapAccepted: { label: 'Swap accepted', amount: () => null },
    Sent: { label: 'Item sent', amount: () => null },
    Confirmed: { label: 'Swap confirmed', amount: () => null },
    SwapCompleted: { label: 'Swap completed', amount: () => null },
    SwapCancelled: { label: 'Swap cancelled', amount: () => null },
    SwapDisputed: { label: 'Swap disputed', amount: () => null },
    SwapResolved: { label: 'Swap resolved', amount: () => null },
  },
  task: {
    TaskPosted: { label: 'Task posted', amount: (a) => a.fee },
    TaskAccepted: { label: 'Task accepted', amount: () => null },
    TaskFunded: { label: 'Task funded', amount: (a) => a.fee },
    PickedUp: { label: 'Task picked up', amount: () => null },
    Completed: { label: 'Task completed', amount: () => null },
    Confirmed: { label: 'Task confirmed', amount: () => null },
    AutoReleased: { label: 'Task auto-released', amount: () => null },
    TaskCancelled: { label: 'Task cancelled', amount: () => null },
    TaskDisputed: { label: 'Task disputed', amount: () => null },
    TaskResolved: { label: 'Task resolved', amount: () => null },
  },
  subscription: {
    SubscriptionCreated: { label: 'Subscription created', amount: (a) => a.fundedAmount },
    CycleFulfilled: { label: 'Cycle fulfilled', amount: () => null },
    CycleReleased: { label: 'Cycle released', amount: () => null },
    SubscriptionCancelled: { label: 'Subscription cancelled', amount: (a) => a.refunded },
    CycleDisputed: { label: 'Cycle disputed', amount: () => null },
    CycleResolved: { label: 'Cycle resolved', amount: () => null },
  },
  bidCircle: {
    Joined: { label: 'Circle joined', amount: () => null },
    Contributed: { label: 'Contribution made', amount: () => null },
    BidCommitted: { label: 'Bid committed', amount: () => null },
    BidRevealed: { label: 'Bid revealed', amount: () => null },
    Settled: { label: 'Circle settled', amount: (a) => a.pot },
  },
  stakeFactory: {
    MarketCreated: { label: 'Stake market created', amount: () => null },
    PositionTaken: { label: 'Position taken', amount: (a) => a.amount },
    MarketResolved: { label: 'Market resolved', amount: () => null },
    MarketAsserted: { label: 'Market asserted', amount: () => null },
    BondSlashed: { label: 'Bond slashed', amount: (a) => a.amount },
    Committed: { label: 'Blind commit', amount: () => null },
    Revealed: { label: 'Blind reveal', amount: (a) => a.amount },
    Forfeited: { label: 'Commit forfeited', amount: (a) => a.amount },
  },
  stakeAmm: {
    LiquidityAdded: { label: 'Liquidity added', amount: (a) => a.amount },
    Bought: { label: 'Position bought', amount: (a) => a.investment },
    FeesWithdrawn: { label: 'Fees withdrawn', amount: (a) => a.amount },
  },
  stakePolicy: {
    MarketConfigured: { label: 'Stake market configured', amount: () => null },
    Banned: { label: 'Account banned', amount: () => null },
  },
  dealTemplate: {
    TemplateRegistered: { label: 'Template registered', amount: () => null },
    TemplateProposed: { label: 'Template proposed', amount: () => null },
    TemplateActivated: { label: 'Template activated', amount: () => null },
    TemplateDeactivated: { label: 'Template deactivated', amount: () => null },
  },
  countryBadge: {
    BadgeAttested: { label: 'Country badge attested', amount: () => null },
  },
  jurisdiction: {
    DisputeRecorded: { label: 'Jurisdiction recorded', amount: () => null },
    VoteCast: { label: 'Juror voted', amount: () => null },
    JuryResolved: { label: 'Jury resolved', amount: () => null },
  },
  paymaster: {
    TargetAdded: { label: 'Paymaster target added', amount: () => null },
    TargetRemoved: { label: 'Paymaster target removed', amount: () => null },
  },
  reputationStake: {
    Staked: { label: 'Vouch staked', amount: (a) => a.amount },
    Unstaked: { label: 'Vouch unstaked', amount: (a) => a.amount },
    FeeAccrued: { label: 'Vouch fee accrued', amount: (a) => a.amount },
    Slashed: { label: 'Vouch slashed', amount: (a) => a.amount },
  },
};

/// Which addresses an event is attributable to (array, lowercased; empty when unknown).
/// FoodBarn events carry `user`; EscrowVault events resolve through the agreementId→parties
/// map (built from `Created` events, whose buyer/seller come from calldata decoding in
/// indexer.mjs). Deal-kind + Stake events carry IDs only — still deferred (see README).
function partiesOf(e, agreementParties) {
  if (e.surface === 'foodbarn') {
    const u = lower(e.args?.user);
    return u ? [u] : [];
  }
  if (e.surface === 'escrow') {
    const p = agreementParties[e.args?.agreementId];
    return p ? p.filter(Boolean) : [];
  }
  return [];
}

/// Replay FoodBarn balance transitions exactly (see FoodBarnVault.sol §money model).
/// `available` is the spendable-cash balance shown in the wallet bar.
function applyFoodbarn(wallets, e, addr) {
  if (!addr) return;
  const w = wallets[addr] ??= { available: 0n, foodPool: 0n, foodOnly: 0n, pendingFee: 0n, refunded: 0n };
  switch (e.event) {
    case 'Funded':
      w.available += bi(e.args.amount);
      break;
    case 'FoodOnlyMinted':
      w.foodOnly += bi(e.args.amount);
      break;
    case 'BoxesMarked':
      w.available -= bi(e.args.amount);
      w.foodPool += bi(e.args.food);
      w.pendingFee += bi(e.args.fee);
      break;
    case 'Dispatched':
      w.foodPool -= bi(e.args.food);
      w.pendingFee -= bi(e.args.fee);
      break;
    case 'Refunded':
      w.refunded += bi(e.args.amount);
      w.available = 0n;
      w.foodPool = 0n;
      w.pendingFee = 0n;
      break;
    default:
      break;
  }
}

/// Aggregate EscrowVault agreement lifecycle (agreementId-keyed) for the feed + party
/// attribution + "locked" balance.
function applyEscrow(agreements, e) {
  const id = e.args?.agreementId;
  if (!id) return;
  const a = agreements[id] ??= { fundedAmount: '0', released: '0', status: 'none', buyer: null, seller: null, events: [] };
  a.events.push(e.event);
  switch (e.event) {
    case 'Created':
      a.fundedAmount = s(e.args.fundedAmount);
      if (e.args.buyer) a.buyer = lower(e.args.buyer);
      if (e.args.seller) a.seller = lower(e.args.seller);
      break;
    case 'Funded':
      a.status = 'funded';
      break;
    case 'MilestoneReleased':
      a.released = s(bi(a.released) + bi(e.args.amount));
      break;
    case 'Disputed':
      a.status = 'disputed';
      break;
    case 'Resolved':
      // A buyer-wins resolution emits Resolved before RefundDue; preserve 'refund-due'
      // if a RefundDue for this agreement was somehow applied first.
      if (a.status !== 'refund-due') a.status = e.args.buyerWins ? 'resolved-buyer' : 'resolved-seller';
      break;
    case 'RefundDue': // gap fix #3: buyer-wins dispute → kobo claimable via claimRefund (pull-based)
      a.status = 'refund-due';
      a.refundable = s(e.args.amount);
      break;
    case 'RefundClaimed': // pull executed — the mirror leg can settle off-chain against this event
      a.status = 'refunded';
      a.refunded = s(e.args.amount);
      delete a.refundable;
      break;
    case 'Cancelled': // unfunded TTL sweep (terminal; no money ever moved)
      a.status = 'cancelled';
      break;
    default:
      break;
  }
}

/// Replay a list of normalized events into a projection.
/// @returns { wallets, activity, agreements, escrowLocked } — JSON-safe (BigInt → string).
export function project(events = []) {
  const wallets = {}; // address(lower) -> FoodBarn Wallet (BigInt during replay)
  const agreements = {}; // agreementId -> lifecycle
  const agreementParties = {}; // agreementId -> [buyer, seller] (lowercased)
  const activity = []; // oldest -> newest

  // Pass 1: escrow lifecycle + parties (Created carries buyer/seller from calldata decode).
  for (const e of events) {
    if (e.surface !== 'escrow') continue;
    applyEscrow(agreements, e);
    if (e.event === 'Created' && (e.args?.buyer || e.args?.seller)) {
      agreementParties[e.args.agreementId] = [lower(e.args.buyer), lower(e.args.seller)];
    }
  }

  // Pass 2: activity feed + FoodBarn balances.
  for (const e of events) {
    if (NOISE.has(e.event)) continue;
    const meta = LABELS[e.surface]?.[e.event];
    if (meta) {
      const amount = meta.amount(e.args ?? {});
      activity.push({
        id: `${e.tx}:${e.logIndex ?? `${e.surface}:${e.event}:${e.block}`}`,
        surface: e.surface,
        event: e.event,
        label: meta.label,
        addresses: partiesOf(e, agreementParties),
        amountKobo: amount == null ? null : s(amount),
        block: e.block,
        tx: e.tx,
      });
    }
    if (e.surface === 'foodbarn') applyFoodbarn(wallets, e, lower(e.args?.user));
  }

  // Escrow "locked" balance: the buyer's funded-but-not-released kobo, per funded
  // agreement (mirrors the wallet bar's "locked in escrow" figure).
  const escrowLocked = {};
  for (const a of Object.values(agreements)) {
    if (a.status !== 'funded' || !a.buyer) continue;
    const locked = bi(a.fundedAmount) - bi(a.released);
    if (locked > 0n) escrowLocked[a.buyer] = s(bi(escrowLocked[a.buyer] ?? 0n) + locked);
  }

  // Stable-sort the feed by block number ascending so a multi-surface ledger reads in
  // correct time order (within a block, ledger insertion order is preserved).
  activity.sort((a, b) => Number(a.block) - Number(b.block));

  // Serialize BigInt wallets → strings for JSON round-trip.
  const serialized = {};
  for (const [addr, w] of Object.entries(wallets)) {
    serialized[addr] = {
      available: s(w.available),
      foodPool: s(w.foodPool),
      foodOnly: s(w.foodOnly),
      pendingFee: s(w.pendingFee),
      refunded: s(w.refunded),
    };
  }

  return { wallets: serialized, activity, agreements, escrowLocked };
}

/// The wallet view for a single address (all-zero when unseen). `available` is the
/// spendable-cash figure; `lockedKobo` is escrow funds the address has committed as buyer.
export function balanceOf(projection, address) {
  const a = lower(address);
  const w = projection.wallets[a] ?? null;
  return {
    ...(w ?? { available: '0', foodPool: '0', foodOnly: '0', pendingFee: '0', refunded: '0' }),
    lockedKobo: projection.escrowLocked[a] ?? '0',
  };
}

/// Activity feed filtered to an address (if given), newest first.
export function activityFor(projection, { address = null, limit = 50 } = {}) {
  let items = projection.activity;
  if (address) {
    const a = lower(address);
    items = items.filter((i) => i.addresses?.includes(a));
  }
  return items.slice(-limit).reverse();
}

/// Vendor view for one address (BuyChat 3.0 plan P2 §6): the deals where the address
/// is the seller, plus revenue/order aggregates. Pure over the projection — no chain
/// reads, no floats. Money is integer kobo as decimal strings.
///
/// Revenue is the sum of `released` across the seller's deals (what the chain has
/// actually moved to the seller); `fundedKobo` is what buyers have committed. Deals
/// with no attributed seller (Created without calldata enrichment) are excluded.
export function vendorSummary(projection, address) {
  const a = lower(address);
  const deals = [];
  let fundedKobo = 0n;
  let releasedKobo = 0n;
  const byStatus = { none: 0, funded: 0, disputed: 0, 'resolved-buyer': 0, 'resolved-seller': 0 };

  for (const [id, ag] of Object.entries(projection.agreements)) {
    if (!a || ag.seller !== a) continue;
    deals.push({
      agreementId: id,
      status: ag.status,
      fundedAmountKobo: ag.fundedAmount,
      releasedKobo: ag.released,
      buyer: ag.buyer,
    });
    fundedKobo += bi(ag.fundedAmount);
    releasedKobo += bi(ag.released);
    byStatus[ag.status] = (byStatus[ag.status] ?? 0) + 1;
  }

  return {
    address: a,
    deals: deals.reverse(), // newest-created first (agreements are insertion-ordered)
    revenueKobo: s(releasedKobo),
    fundedKobo: s(fundedKobo),
    orders: deals.length,
    byStatus,
  };
}
