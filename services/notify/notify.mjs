// OpenShop notification engine — maps on-chain events + service actions to user-facing
// notifications. Pure core: no I/O, no network, trivially testable.
//
// Design:
//   - Events come from the indexer (on-chain) or service actions (OTP, agent approvals).
//   - Each event maps to a notification type with a category (for preference gating).
//   - Recipients are resolved from event args (buyer/seller addresses, etc.).
//   - Preferences gate delivery: per-category opt-in/out, quiet hours, daily caps.
//   - Notifications are stored in a JSON ledger (same pattern as the indexer).
//
// Money rule: integer kobo only, never floats.

/// Notification categories (for preference gating).
export const CATEGORIES = {
  DEALS: 'deals',       // escrow lifecycle, milestones, disputes
  MONEY: 'money',       // funding, releases, refunds
  AGENT: 'agent',       // agent key grants/revokes, approvals
  IDENTITY: 'identity', // KYC, account linking
  SYSTEM: 'system',     // protocol config, general
};

/// Notification types mapped from on-chain events.
/// Each entry: { type, category, title, body, recipients }
/// - `recipients` is a function that takes event args and returns an array of addresses.
/// - `title`/`body` are templates with `{placeholder}` syntax.
export const NOTIFICATION_TYPES = {
  // Escrow lifecycle
  escrow_created: {
    category: CATEGORIES.DEALS,
    title: 'New agreement created',
    body: 'A new agreement has been created. Review the terms to proceed.',
    recipients: (args) => [args.buyer, args.seller].filter(Boolean),
  },
  escrow_funded: {
    category: CATEGORIES.MONEY,
    title: 'Escrow funded',
    body: 'Funds have been deposited into escrow. You can now proceed with the agreement.',
    recipients: (args) => [args.seller].filter(Boolean),
  },
  milestone_released: {
    category: CATEGORIES.MONEY,
    title: 'Milestone released',
    body: 'A milestone has been released. Check your balance.',
    recipients: (args) => [args.seller].filter(Boolean),
  },
  dispute_raised: {
    category: CATEGORIES.DEALS,
    title: 'Dispute raised',
    body: 'A dispute has been raised on an agreement. Review the details.',
    recipients: (args) => [args.buyer, args.seller].filter(Boolean),
  },
  dispute_resolved: {
    category: CATEGORIES.DEALS,
    title: 'Dispute resolved',
    body: 'A dispute has been resolved. Check the outcome.',
    recipients: (args) => [args.buyer, args.seller].filter(Boolean),
  },
  holdback_released: {
    category: CATEGORIES.MONEY,
    title: 'Holdback released',
    body: 'The holdback period has ended. Funds have been released.',
    recipients: (args) => [args.seller].filter(Boolean),
  },

  // KYC / identity
  kyc_set: {
    category: CATEGORIES.IDENTITY,
    title: 'KYC verified',
    body: 'Your KYC tier has been set. You can now transact at your new tier level.',
    recipients: (args) => [args.account].filter(Boolean),
  },
  account_linked: {
    category: CATEGORIES.IDENTITY,
    title: 'Account linked',
    body: 'Your smart account has been linked to your KYC identity.',
    recipients: (args) => [args.account].filter(Boolean),
  },

  // Agent / policy
  agent_key_granted: {
    category: CATEGORIES.AGENT,
    title: 'Agent key granted',
    body: 'An agent session key has been granted. Review the permissions.',
    recipients: (args) => [args.principal].filter(Boolean),
  },
  agent_key_revoked: {
    category: CATEGORIES.AGENT,
    title: 'Agent key revoked',
    body: 'An agent session key has been revoked.',
    recipients: (args) => [args.principal].filter(Boolean),
  },
  principal_frozen: {
    category: CATEGORIES.AGENT,
    title: 'Principal frozen',
    body: 'Your principal account has been frozen. Contact support if this is unexpected.',
    recipients: (args) => [args.principal].filter(Boolean),
  },

  // Task vault
  task_posted: {
    category: CATEGORIES.DEALS,
    title: 'Task posted',
    body: 'A new task has been posted. Review the details to accept.',
    recipients: (args) => [args.poster].filter(Boolean),
  },
  task_accepted: {
    category: CATEGORIES.DEALS,
    title: 'Task accepted',
    body: 'Your task has been accepted by a handler.',
    recipients: (args) => [args.poster].filter(Boolean),
  },
  task_completed: {
    category: CATEGORIES.DEALS,
    title: 'Task completed',
    body: 'The task has been marked complete. Confirm to release funds.',
    recipients: (args) => [args.poster].filter(Boolean),
  },
  task_disputed: {
    category: CATEGORIES.DEALS,
    title: 'Task disputed',
    body: 'A dispute has been raised on a task.',
    recipients: (args) => [args.poster, args.handler].filter(Boolean),
  },
  task_resolved: {
    category: CATEGORIES.DEALS,
    title: 'Task dispute resolved',
    body: 'The task dispute has been resolved.',
    recipients: (args) => [args.poster, args.handler].filter(Boolean),
  },

  // Rental
  rental_created: {
    category: CATEGORIES.DEALS,
    title: 'Rental booking created',
    body: 'A new rental booking has been created.',
    recipients: (args) => [args.owner, args.renter].filter(Boolean),
  },
  rental_funded: {
    category: CATEGORIES.MONEY,
    title: 'Rental funded',
    body: 'The rental booking has been funded.',
    recipients: (args) => [args.owner].filter(Boolean),
  },
  rental_returned: {
    category: CATEGORIES.DEALS,
    title: 'Item returned',
    body: 'The rental item has been returned. Inspection pending.',
    recipients: (args) => [args.owner].filter(Boolean),
  },

  // Subscription
  subscription_created: {
    category: CATEGORIES.DEALS,
    title: 'Subscription created',
    body: 'A new subscription has been created.',
    recipients: (args) => [args.buyer, args.seller].filter(Boolean),
  },
  subscription_cancelled: {
    category: CATEGORIES.DEALS,
    title: 'Subscription cancelled',
    body: 'The subscription has been cancelled. Refund processed.',
    recipients: (args) => [args.buyer, args.seller].filter(Boolean),
  },

  // Swap
  swap_created: {
    category: CATEGORIES.DEALS,
    title: 'Swap created',
    body: 'A new swap has been proposed.',
    recipients: (args) => [args.initiator, args.counterparty].filter(Boolean),
  },
  swap_completed: {
    category: CATEGORIES.DEALS,
    title: 'Swap completed',
    body: 'The swap has been completed.',
    recipients: (args) => [args.initiator, args.counterparty].filter(Boolean),
  },

  // FoodBarn
  foodbarn_funded: {
    category: CATEGORIES.MONEY,
    title: 'Food wallet funded',
    body: 'Your food wallet has been funded.',
    recipients: (args) => [args.user].filter(Boolean),
  },
  foodbarn_dispatched: {
    category: CATEGORIES.DEALS,
    title: 'Food dispatched',
    body: 'Your food order has been dispatched.',
    recipients: (args) => [args.user].filter(Boolean),
  },
  foodbarn_refunded: {
    category: CATEGORIES.MONEY,
    title: 'Food wallet refunded',
    body: 'Your food wallet has been refunded.',
    recipients: (args) => [args.user].filter(Boolean),
  },

  // Stake
  stake_staked: {
    category: CATEGORIES.MONEY,
    title: 'Stake locked',
    body: 'Your stake has been locked for reputation.',
    recipients: (args) => [args.staker].filter(Boolean),
  },
  stake_slashed: {
    category: CATEGORIES.MONEY,
    title: 'Stake slashed',
    body: 'Part of your stake has been slashed.',
    recipients: (args) => [args.staker].filter(Boolean),
  },

  // Agent approvals (embedded OpenCode host)
  approval_requested: {
    category: CATEGORIES.AGENT,
    title: 'Approval needed',
    body: 'Your agent prepared an agreement. Open the app to approve or reject it — it expires in 5 minutes.',
    recipients: (args) => [args.account].filter(Boolean),
  },
  approval_confirmed: {
    category: CATEGORIES.AGENT,
    title: 'Approval confirmed',
    body: 'You approved the agreement. Sign it with your wallet to create it on chain.',
    recipients: (args) => [args.account].filter(Boolean),
  },
  approval_rejected: {
    category: CATEGORIES.AGENT,
    title: 'Approval rejected',
    body: 'The prepared agreement was discarded. Ask your agent to prepare it again if needed.',
    recipients: (args) => [args.account].filter(Boolean),
  },
  approval_expired: {
    category: CATEGORIES.AGENT,
    title: 'Approval expired',
    body: 'The approval window closed after 5 minutes. Please sign in and ask your agent to prepare the agreement again.',
    recipients: (args) => [args.account].filter(Boolean),
  },

  // System
  protocol_param_set: {
    category: CATEGORIES.SYSTEM,
    title: 'Protocol parameter updated',
    body: 'A protocol parameter has been updated.',
    recipients: () => [], // broadcast to all
  },
};

/// Map on-chain events to notification types.
/// Returns an array of { type, args } or empty array if no notification.
export function mapEventToNotifications(event) {
  const { surface, event: eventName, args } = event;

  switch (surface) {
    case 'escrow':
      return mapEscrowEvent(eventName, args);
    case 'kyc':
      return mapKycEvent(eventName, args);
    case 'policy':
      return mapPolicyEvent(eventName, args);
    case 'task':
      return mapTaskEvent(eventName, args);
    case 'rental':
      return mapRentalEvent(eventName, args);
    case 'subscription':
      return mapSubscriptionEvent(eventName, args);
    case 'swap':
      return mapSwapEvent(eventName, args);
    case 'foodbarn':
      return mapFoodbarnEvent(eventName, args);
    case 'reputation':
      return mapReputationEvent(eventName, args);
    case 'approval':
      return mapApprovalEvent(eventName, args);
    default:
      return [];
  }
}

function mapApprovalEvent(eventName, args) {
  switch (eventName) {
    case 'Requested':
      return [{ type: 'approval_requested', args }];
    case 'Confirmed':
      return [{ type: 'approval_confirmed', args }];
    case 'Rejected':
      return [{ type: 'approval_rejected', args }];
    case 'Expired':
      return [{ type: 'approval_expired', args }];
    default:
      return [];
  }
}

function mapEscrowEvent(eventName, args) {
  switch (eventName) {
    case 'Created':
      return [{ type: 'escrow_created', args }];
    case 'Funded':
      return [{ type: 'escrow_funded', args }];
    case 'MilestoneReleased':
      return [{ type: 'milestone_released', args }];
    case 'Disputed':
      return [{ type: 'dispute_raised', args }];
    case 'Resolved':
      return [{ type: 'dispute_resolved', args }];
    case 'HoldbackReleased':
      return [{ type: 'holdback_released', args }];
    default:
      return [];
  }
}

function mapKycEvent(eventName, args) {
  switch (eventName) {
    case 'KycSet':
      return [{ type: 'kyc_set', args }];
    case 'AccountLinked':
      return [{ type: 'account_linked', args }];
    default:
      return [];
  }
}

function mapPolicyEvent(eventName, args) {
  switch (eventName) {
    case 'KeyGranted':
      return [{ type: 'agent_key_granted', args }];
    case 'KeyRevoked':
      return [{ type: 'agent_key_revoked', args }];
    case 'PrincipalFrozen':
      return [{ type: 'principal_frozen', args }];
    default:
      return [];
  }
}

function mapTaskEvent(eventName, args) {
  switch (eventName) {
    case 'TaskPosted':
      return [{ type: 'task_posted', args }];
    case 'TaskAccepted':
      return [{ type: 'task_accepted', args }];
    case 'Completed':
      return [{ type: 'task_completed', args }];
    case 'TaskDisputed':
      return [{ type: 'task_disputed', args }];
    case 'TaskResolved':
      return [{ type: 'task_resolved', args }];
    default:
      return [];
  }
}

function mapRentalEvent(eventName, args) {
  switch (eventName) {
    case 'BookingCreated':
      return [{ type: 'rental_created', args }];
    case 'BookingFunded':
      return [{ type: 'rental_funded', args }];
    case 'Returned':
      return [{ type: 'rental_returned', args }];
    default:
      return [];
  }
}

function mapSubscriptionEvent(eventName, args) {
  switch (eventName) {
    case 'SubscriptionCreated':
      return [{ type: 'subscription_created', args }];
    case 'SubscriptionCancelled':
      return [{ type: 'subscription_cancelled', args }];
    default:
      return [];
  }
}

function mapSwapEvent(eventName, args) {
  switch (eventName) {
    case 'SwapCreated':
      return [{ type: 'swap_created', args }];
    case 'SwapCompleted':
      return [{ type: 'swap_completed', args }];
    default:
      return [];
  }
}

function mapFoodbarnEvent(eventName, args) {
  switch (eventName) {
    case 'Funded':
      return [{ type: 'foodbarn_funded', args }];
    case 'Dispatched':
      return [{ type: 'foodbarn_dispatched', args }];
    case 'Refunded':
      return [{ type: 'foodbarn_refunded', args }];
    default:
      return [];
  }
}

function mapReputationEvent(eventName, args) {
  switch (eventName) {
    case 'Staked':
      return [{ type: 'stake_staked', args }];
    case 'Slashed':
      return [{ type: 'stake_slashed', args }];
    default:
      return [];
  }
}

/// Resolve recipients for a notification type.
/// Returns an array of addresses (lowercased). Defensive: a malformed event (missing
/// args) yields no recipients instead of throwing, so one bad event can't 500 ingest.
export function resolveRecipients(type, args) {
  const spec = NOTIFICATION_TYPES[type];
  if (!spec) return [];
  let recipients;
  try {
    recipients = spec.recipients(args ?? {});
  } catch {
    return [];
  }
  return recipients.map((r) => (typeof r === 'string' ? r.toLowerCase() : null)).filter(Boolean);
}

/// Check if a notification type should be delivered to a user based on preferences.
/// Preferences: { [category]: boolean } — true = enabled, false = muted.
/// Default: all categories enabled.
export function shouldDeliver(type, prefs) {
  const spec = NOTIFICATION_TYPES[type];
  if (!spec) return false;
  const category = spec.category;
  // Default: all enabled unless explicitly muted.
  return prefs[category] !== false;
}

/// Create a notification object from an event.
/// Returns null if the event doesn't map to a notification.
export function createNotification(event, { now = Date.now() } = {}) {
  const notifications = mapEventToNotifications(event);
  if (notifications.length === 0) return null;

  const { type, args } = notifications[0];
  const spec = NOTIFICATION_TYPES[type];
  const recipients = resolveRecipients(type, args);

  return {
    id: `${event.tx}:${event.logIndex ?? '0'}:${type}`,
    type,
    category: spec.category,
    title: spec.title,
    body: spec.body,
    recipients,
    args,
    createdAt: now,
    read: false,
  };
}

/// Filter notifications for a specific address.
export function filterForAddress(notifications, address) {
  const lower = address.toLowerCase();
  return notifications.filter((n) => n.recipients.includes(lower));
}

/// Mark notifications as read.
export function markAsRead(notifications, address) {
  const lower = address.toLowerCase();
  return notifications.map((n) => {
    if (n.recipients.includes(lower) && !n.read) {
      return { ...n, read: true };
    }
    return n;
  });
}

/// Count unread notifications for an address.
export function countUnread(notifications, address) {
  const lower = address.toLowerCase();
  return notifications.filter((n) => n.recipients.includes(lower) && !n.read).length;
}

/// Default preferences (all categories enabled).
export function defaultPrefs() {
  return {
    [CATEGORIES.DEALS]: true,
    [CATEGORIES.MONEY]: true,
    [CATEGORIES.AGENT]: true,
    [CATEGORIES.IDENTITY]: true,
    [CATEGORIES.SYSTEM]: true,
  };
}

/// Merge user preferences with defaults.
export function resolvePrefs(userPrefs) {
  return { ...defaultPrefs(), ...(userPrefs ?? {}) };
}
