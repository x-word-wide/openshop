// OpenShop tool dispatch: the deterministic hands behind the OpenCode plugin.
// TOOLS is the single source of truth for names/descriptions; callTool runs
// one. The money gate is enforced by services/opencode/plugin.mjs before
// every call. This module never holds keys and never sends a transaction.

import { discover, getAgent } from './agent-registry.mjs';
import {
  AgreementSession,
  defaultSession,
  parseDealDraft,
  validateDraft,
  draftClauses,
  ToolError,
  DEAL_KINDS,
  BPS,
  MAX_MILESTONES,
  MAX_FEE_BPS,
  DEFAULT_FEE_BPS,
  DEFAULT_DISPUTE_WINDOW_DAYS,
} from '../chat/tools.mjs';
import { resolveHandle as defaultResolveHandle } from '../chat/resolve.mjs';
import { readAgreement as defaultReadAgreement } from '../chat/chain.mjs';
import { ListingStore } from '../chat/listings.mjs';
import { NegotiationStore } from '../chat/offers.mjs';
import {
  buildRaiseDisputeRequest,
  buildResolveDisputeRequest,
  buildClaimRefundRequest,
  buildReleaseHoldbackRequest,
  buildCancelUnfundedRequest,
  buildApproveMilestoneRequest,
  buildAutoReleaseRequest,
  buildRaisePostCompletionDisputeRequest,
  buildResolvePostCompletionDisputeRequest,
} from '../chat/disputes.mjs';

const TOOLS = [
  {
    name: 'discover_agents',
    description: 'Discover OpenShop agents by handle substring or capability.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Handle substring or capability to match' } },
    },
  },
  {
    name: 'get_agent',
    description: 'Get an OpenShop agent by @handle.',
    inputSchema: { type: 'object', properties: { handle: { type: 'string' } }, required: ['handle'] },
  },
  {
    name: 'openshop_parse_deal',
    description:
      'Parse a free-text deal description into a draft (handles, amount in kobo, milestones, fee). Role assignment is a guess — confirm buyer/seller with the human.',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'e.g. "I need @kemi to design a logo for @tunde for ₦50,000, split 50/50"' },
        defaultFeeBps: { type: 'integer', description: `Fee in basis points if not stated (default ${DEFAULT_FEE_BPS})` },
      },
      required: ['text'],
    },
  },
  {
    name: 'openshop_validate_deal',
    description:
      'Validate a draft against OpenShop escrow rules (handles, exact kobo milestone sum, fee bounds, dispute window). Returns errors, warnings and the funded total.',
    inputSchema: {
      type: 'object',
      properties: { draft: { type: 'object', description: 'A draft from openshop_parse_deal or the model' } },
      required: ['draft'],
    },
  },
  {
    name: 'openshop_draft_clauses',
    description:
      'Return deterministic clause templates for a deal kind (sale, milestone, rental, swap, task, subscription). Starting points for contracts/agreements, not legal advice.',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: DEAL_KINDS },
        facts: { type: 'object', description: 'Optional facts to attach (parties, dates, deliverables)' },
      },
      required: ['kind'],
    },
  },
  {
    name: 'openshop_prepare_agreement',
    description:
      'Validate a draft and prepare the exact createAgreement call. Returns a single-use confirmToken — NOT a transaction. Show the summary to the human, then call openshop_confirm_agreement.',
    inputSchema: {
      type: 'object',
      properties: {
        draft: { type: 'object' },
        addresses: {
          type: 'object',
          properties: { buyerAddress: { type: 'string' }, sellerAddress: { type: 'string' } },
          description: 'Resolve @handles with openshop_resolve_handle if not already known',
        },
        preparedBy: { type: 'string', description: 'Handle of the agent preparing the agreement' },
      },
      required: ['draft'],
    },
  },
  {
    name: 'openshop_confirm_agreement',
    description:
      'Second call of the two-call gate. Requires the confirmToken AND confirmed:true after the human approves. The prepared terms are immutable — the token binds them. Returns the ready-to-sign request and a signUrl for the user\'s own wallet.',
    inputSchema: {
      type: 'object',
      properties: {
        confirmToken: { type: 'string' },
        confirmed: { type: 'boolean', description: 'Must be true; set only after explicit human approval' },
      },
      required: ['confirmToken', 'confirmed'],
    },
  },
  {
    name: 'openshop_get_pending',
    description:
      'Read a pending_confirmation record by confirmToken (approval card data: summary, request, expiresAt). Does not consume the token.',
    inputSchema: { type: 'object', properties: { confirmToken: { type: 'string' } }, required: ['confirmToken'] },
  },
  {
    name: 'openshop_reject_agreement',
    description: 'Reject a pending_confirmation record by confirmToken. Discards the token so confirm can never release it.',
    inputSchema: { type: 'object', properties: { confirmToken: { type: 'string' } }, required: ['confirmToken'] },
  },
  {
    name: 'openshop_get_agreement',
    description:
      'Read an agreement\'s on-chain state (status, funded amount, fee, released amount, auto-release). Read-only. Use it after a wallet signs to report what actually happened — never guess a payment.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string', description: '0x-prefixed 32-byte agreement id from the Created event' },
      },
      required: ['agreementId'],
    },
  },
  {
    name: 'openshop_resolve_handle',
    description: 'Resolve an OpenShop @handle to its on-chain account address (read-only).',
    inputSchema: { type: 'object', properties: { handle: { type: 'string' } }, required: ['handle'] },
  },
  {
    name: 'openshop_get_policy',
    description:
      'Read the deterministic agreement limits and money rules the tools enforce (kobo integers, fee ceiling, milestone count, dispute window).',
    inputSchema: { type: 'object', properties: {} },
  },
  // ---- Listing (seller-controlled, price locked once active) ----
  {
    name: 'openshop_create_listing',
    description:
      'Create a listing: title, price (kobo, >0), kind, terms. One active listing per (seller, title). Price is locked once active.',
    inputSchema: {
      type: 'object',
      properties: {
        sellerHandle: { type: 'string' },
        title: { type: 'string' },
        priceKobo: { type: 'string', description: 'Kobo integer string, e.g. "5000000" for ₦50,000' },
        kind: { type: 'string', enum: DEAL_KINDS },
        terms: { type: 'string', description: 'Optional listing terms' },
      },
      required: ['sellerHandle', 'title', 'priceKobo'],
    },
  },
  {
    name: 'openshop_list_listings',
    description: 'List listings, optionally filtered by sellerHandle or status.',
    inputSchema: {
      type: 'object',
      properties: {
        sellerHandle: { type: 'string' },
        status: { type: 'string', enum: ['active', 'unlisted', 'sold'] },
      },
    },
  },
  {
    name: 'openshop_get_listing',
    description: 'Get one listing by id (price, seller, kind, status).',
    inputSchema: { type: 'object', properties: { listingId: { type: 'string' } }, required: ['listingId'] },
  },
  {
    name: 'openshop_unlist',
    description: 'Unlist a listing. Only the listing seller; only while active.',
    inputSchema: {
      type: 'object',
      properties: { listingId: { type: 'string' }, sellerHandle: { type: 'string' } },
      required: ['listingId', 'sellerHandle'],
    },
  },
  // ---- Buying (prepare step: price read from the stored listing, never the model) ----
  {
    name: 'openshop_buy_listing',
    description:
      'Buy an active listing at its stored price. Returns a single-use confirmToken — NOT a transaction. Show the summary, then call openshop_confirm_agreement.',
    inputSchema: {
      type: 'object',
      properties: {
        listingId: { type: 'string' },
        buyerHandle: { type: 'string' },
        addresses: {
          type: 'object',
          properties: { buyerAddress: { type: 'string' }, sellerAddress: { type: 'string' } },
          description: 'Resolve @handles with openshop_resolve_handle if not already known',
        },
      },
      required: ['listingId', 'buyerHandle'],
    },
  },
  // ---- Negotiation (offers, counters, accept/reject) ----
  {
    name: 'openshop_propose_offer',
    description: 'Propose a price on a listing. One pending offer per buyer per listing; price must be >0 and <= listing price.',
    inputSchema: {
      type: 'object',
      properties: {
        listingId: { type: 'string' },
        buyerHandle: { type: 'string' },
        sellerHandle: { type: 'string' },
        priceKobo: { type: 'string', description: 'Kobo integer string' },
      },
      required: ['listingId', 'buyerHandle', 'sellerHandle', 'priceKobo'],
    },
  },
  {
    name: 'openshop_counter_offer',
    description: 'Counter a pending offer. Only the other party (relative to the last actor), and the price must change and stay <= listing price.',
    inputSchema: {
      type: 'object',
      properties: {
        offerId: { type: 'string' },
        byHandle: { type: 'string', description: 'The countering party (buyer or seller)' },
        priceKobo: { type: 'string', description: 'Kobo integer string' },
        maxPriceKobo: { type: 'string', description: 'Optional ceiling; defaults to the listing price' },
      },
      required: ['offerId', 'byHandle', 'priceKobo'],
    },
  },
  {
    name: 'openshop_accept_offer',
    description: 'Accept a pending offer (seller only). Prepares an agreement at the negotiated price and returns a confirmToken.',
    inputSchema: {
      type: 'object',
      properties: {
        offerId: { type: 'string' },
        sellerHandle: { type: 'string' },
        addresses: {
          type: 'object',
          properties: { buyerAddress: { type: 'string' }, sellerAddress: { type: 'string' } },
        },
      },
      required: ['offerId', 'sellerHandle'],
    },
  },
  {
    name: 'openshop_reject_offer',
    description: 'Reject a pending offer (seller only).',
    inputSchema: {
      type: 'object',
      properties: { offerId: { type: 'string' }, sellerHandle: { type: 'string' } },
      required: ['offerId', 'sellerHandle'],
    },
  },
  {
    name: 'openshop_get_offer',
    description: 'Get one offer by id (parties, price, status, expiry).',
    inputSchema: { type: 'object', properties: { offerId: { type: 'string' } }, required: ['offerId'] },
  },
  // ---- Disputes (money: confirmed:true required by the gate) ----
  {
    name: 'openshop_raise_dispute',
    description: 'Build the sign-ready raiseDispute call (agreementId + keccak256 reasonHash). Sign with the buyer or seller wallet.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string' },
        reason: { type: 'string', description: 'Dispute reason — hashed with keccak256' },
        confirmed: { type: 'boolean', description: 'Must be true after explicit human approval' },
      },
      required: ['agreementId', 'reason', 'confirmed'],
    },
  },
  {
    name: 'openshop_resolve_dispute',
    description: 'Build the sign-ready resolveDispute call (agreementId + buyerWins). Only the UMA oracle callback may resolve.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string' },
        buyerWins: { type: 'boolean' },
        confirmed: { type: 'boolean' },
      },
      required: ['agreementId', 'buyerWins', 'confirmed'],
    },
  },
  {
    name: 'openshop_claim_refund',
    description: 'Build the sign-ready claimRefund call. Permissionless relay after a buyer-wins dispute; second call reverts.',
    inputSchema: {
      type: 'object',
      properties: { agreementId: { type: 'string' }, confirmed: { type: 'boolean' } },
      required: ['agreementId', 'confirmed'],
    },
  },
  {
    name: 'openshop_release_holdback',
    description: 'Build the sign-ready releaseHoldback call (post-completion window).',
    inputSchema: {
      type: 'object',
      properties: { agreementId: { type: 'string' }, confirmed: { type: 'boolean' } },
      required: ['agreementId', 'confirmed'],
    },
  },
  {
    name: 'openshop_cancel_unfunded',
    description: 'Build the sign-ready cancelUnfunded call. Sweeps a never-funded agreement past unfundedTtl; terminal CANCELLED.',
    inputSchema: {
      type: 'object',
      properties: { agreementId: { type: 'string' }, confirmed: { type: 'boolean' } },
      required: ['agreementId', 'confirmed'],
    },
  },
  {
    name: 'openshop_approve_milestone',
    description: 'Build the sign-ready approveMilestone call (agreementId, seq, proof bytes). Buyer or policy agent only.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string' },
        seq: { type: 'integer', description: 'Milestone index' },
        proof: { type: 'string', description: 'Proof payload bytes (0x-prefixed), defaults to 0x' },
        confirmed: { type: 'boolean' },
      },
      required: ['agreementId', 'seq', 'confirmed'],
    },
  },
  {
    name: 'openshop_auto_release',
    description: 'Build the sign-ready autoReleaseAfterWindow call (agreementId, seq). Only works after autoReleaseAt passes.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string' },
        seq: { type: 'integer' },
        confirmed: { type: 'boolean' },
      },
      required: ['agreementId', 'seq', 'confirmed'],
    },
  },
  {
    name: 'openshop_raise_post_completion_dispute',
    description: 'Build the sign-ready raisePostCompletionDispute call (agreementId + reasonHash). Against the holdback only.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string' },
        reason: { type: 'string' },
        confirmed: { type: 'boolean' },
      },
      required: ['agreementId', 'reason', 'confirmed'],
    },
  },
  {
    name: 'openshop_resolve_post_completion_dispute',
    description: 'Build the sign-ready resolvePostCompletionDispute call (agreementId + ruling uint8 in {0,1,2}). Oracle callback only.',
    inputSchema: {
      type: 'object',
      properties: {
        agreementId: { type: 'string' },
        ruling: { type: 'integer', description: '0=buyer, 1=seller, 2=split' },
        confirmed: { type: 'boolean' },
      },
      required: ['agreementId', 'ruling', 'confirmed'],
    },
  },
];

function policySummary() {
  return {
    money: 'Integer kobo only (₦1 = 100 kobo); amounts are decimal strings over JSON.',
    fee: { defaultBps: DEFAULT_FEE_BPS, draftCeilingBps: MAX_FEE_BPS, hardCapBps: Number(BPS) },
    milestones: { max: MAX_MILESTONES, sumRule: 'milestones must sum exactly to amountKobo' },
    disputeWindowDays: { default: DEFAULT_DISPUTE_WINDOW_DAYS, min: 1, max: 365 },
    onChainGate:
      'src/PolicyAdapter.sol enforces session-key caps, expiry, allowed contracts, kill switch and recovery freeze. These tools are a UX mirror.',
    confirmGate:
      'Money actions need openshop_prepare_agreement then openshop_confirm_agreement with a single-use token and confirmed:true. The server never signs or sends.',
  };
}

function callTool(name, args = {}, deps = {}) {
  deps = {
    session: defaultSession,
    resolveHandle: defaultResolveHandle,
    getAgreement: (id) => defaultReadAgreement(id),
    listings: new ListingStore(),
    offers: new NegotiationStore(),
    ...deps,
  };
  // Approval lifecycle notifications (optional): the session reports requested /
  // confirmed / rejected / expired; listeners are best-effort and cannot block the gate.
  if (typeof deps.onApproval === 'function' && deps.session) {
    deps.session.onEvent = deps.onApproval;
  }
  switch (name) {
    case 'discover_agents':
      return discover(args.query ?? '');
    case 'get_agent':
      return getAgent(args.handle);
    case 'openshop_parse_deal':
      return parseDealDraft({ text: args.text, defaultFeeBps: args.defaultFeeBps });
    case 'openshop_validate_deal':
      return validateDraft(args.draft ?? args);
    case 'openshop_draft_clauses':
      return draftClauses({ kind: args.kind, facts: args.facts });
    case 'openshop_prepare_agreement':
      return deps.session.prepare({
        draft: args.draft ?? args,
        addresses: args.addresses ?? {},
        preparedBy: args.preparedBy ?? null,
      });
    case 'openshop_confirm_agreement':
      return deps.session.confirm(args.confirmToken, { confirmed: args.confirmed });
    case 'openshop_get_pending':
      return deps.session.peek(args.confirmToken);
    case 'openshop_reject_agreement':
      return deps.session.reject(args.confirmToken);
    case 'openshop_get_agreement':
      return Promise.resolve(deps.getAgreement(args.agreementId));
    case 'openshop_resolve_handle':
      return Promise.resolve(deps.resolveHandle(args.handle));
    case 'openshop_get_policy':
      return policySummary();
    // ---- Listing ----
    case 'openshop_create_listing':
      return deps.listings.create(args);
    case 'openshop_list_listings':
      return deps.listings.list(args);
    case 'openshop_get_listing':
      return deps.listings.get(args.listingId);
    case 'openshop_unlist':
      return deps.listings.unlist({ id: args.listingId, sellerHandle: args.sellerHandle });
    // ---- Buying: price read from the stored listing, never from the model ----
    case 'openshop_buy_listing': {
      const listing = deps.listings.get(args.listingId);
      if (listing.status !== 'active') {
        throw new ToolError('not_active', `listing ${listing.id} is ${listing.status}`, { listingId: listing.id });
      }
      const buyer = String(args.buyerHandle ?? '').replace(/^@+/, '').toLowerCase();
      if (!buyer || buyer === listing.sellerHandle) {
        throw new ToolError('same_party', 'buyer and seller must be different', { field: 'buyerHandle' });
      }
      const prepared = deps.session.prepare({
        draft: {
          kind: listing.kind,
          buyerHandle: buyer,
          sellerHandle: listing.sellerHandle,
          amountKobo: listing.priceKobo,
          milestones: [listing.priceKobo],
          feeBps: DEFAULT_FEE_BPS,
          disputeWindowDays: DEFAULT_DISPUTE_WINDOW_DAYS,
          terms: listing.terms,
        },
        addresses: args.addresses ?? {},
        preparedBy: buyer,
      });
      deps.listings.markSold(listing.id);
      return prepared;
    }
    // ---- Negotiation ----
    case 'openshop_propose_offer': {
      const listing = deps.listings.get(args.listingId);
      if (listing.status !== 'active') {
        throw new ToolError('not_active', `listing ${listing.id} is ${listing.status}`, { listingId: listing.id });
      }
      const price = typeof args.priceKobo === 'number' ? String(args.priceKobo) : String(args.priceKobo ?? '');
      if (/^[0-9]+$/.test(price) && BigInt(price) > BigInt(listing.priceKobo)) {
        throw new ToolError('above_listing', `offer ${price} exceeds listing price ${listing.priceKobo}`, { field: 'priceKobo' });
      }
      return deps.offers.propose({ ...args, sellerHandle: listing.sellerHandle });
    }
    case 'openshop_counter_offer': {
      let maxPriceKobo = args.maxPriceKobo;
      if (maxPriceKobo == null) {
        const offer = deps.offers.get(args.offerId);
        maxPriceKobo = deps.listings.get(offer.listingId)?.priceKobo;
      }
      return deps.offers.counter({ ...args, maxPriceKobo });
    }
    case 'openshop_accept_offer': {
      // Validate first, prepare second, accept LAST: a bad address must not
      // burn the offer before a confirmToken exists.
      const pending = deps.offers.get(args.offerId);
      if (pending.status !== 'pending') {
        throw new ToolError('not_pending', `offer ${pending.id} is ${pending.status}`, { offerId: pending.id });
      }
      if (String(args.sellerHandle ?? '').replace(/^@+/, '').toLowerCase() !== pending.sellerHandle) {
        throw new ToolError('not_seller', 'only the seller can accept an offer', { offerId: pending.id });
      }
      const listing = deps.listings.get(pending.listingId);
      const prepared = deps.session.prepare({
        draft: {
          kind: listing.kind,
          buyerHandle: pending.buyerHandle,
          sellerHandle: pending.sellerHandle,
          amountKobo: pending.priceKobo,
          milestones: [pending.priceKobo],
          feeBps: DEFAULT_FEE_BPS,
          disputeWindowDays: DEFAULT_DISPUTE_WINDOW_DAYS,
          terms: listing.terms,
        },
        addresses: args.addresses ?? {},
        preparedBy: pending.sellerHandle,
      });
      deps.offers.accept({ offerId: args.offerId, sellerHandle: args.sellerHandle });
      if (listing.status === 'active') deps.listings.markSold(listing.id);
      return prepared;
    }
    case 'openshop_reject_offer':
      return deps.offers.reject({ offerId: args.offerId, sellerHandle: args.sellerHandle });
    case 'openshop_get_offer':
      return deps.offers.get(args.offerId);
    // ---- Disputes ----
    case 'openshop_raise_dispute':
      return buildRaiseDisputeRequest(args);
    case 'openshop_resolve_dispute':
      return buildResolveDisputeRequest(args);
    case 'openshop_claim_refund':
      return buildClaimRefundRequest(args);
    case 'openshop_release_holdback':
      return buildReleaseHoldbackRequest(args);
    case 'openshop_cancel_unfunded':
      return buildCancelUnfundedRequest(args);
    case 'openshop_approve_milestone':
      return buildApproveMilestoneRequest(args);
    case 'openshop_auto_release':
      return buildAutoReleaseRequest(args);
    case 'openshop_raise_post_completion_dispute':
      return buildRaisePostCompletionDisputeRequest(args);
    case 'openshop_resolve_post_completion_dispute':
      return buildResolvePostCompletionDisputeRequest(args);
    default:
      throw new ToolError('unknown_tool', `Unknown tool: ${name}`, { tool: name });
  }
}

export { callTool, TOOLS, policySummary };
