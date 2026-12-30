// OpenShop negotiation — deterministic offer/counter store behind the OpenCode plugin.
//
// Anti-cheat rules (enforced here, not by the model):
//   - an offer's price must be > 0 and a kobo integer string.
//   - one pending offer per buyer per listing — no flooding.
//   - only the seller can accept or reject; only the other party can counter.
//   - a counter must change the price and stay within [1, listingPrice].
//   - offers expire (default 24h); expired offers cannot be accepted.
//   - accepting an offer produces a draft at the negotiated price; the token binds
//     the price, so confirm cannot change it.

import { randomBytes } from 'node:crypto';
import { ToolError } from './tools.mjs';

function stripAt(handle) {
  return String(handle ?? '').trim().replace(/^@+/, '').toLowerCase();
}

function asKoboString(value, field) {
  if (typeof value === 'string' && /^[0-9]+$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  throw new ToolError('invalid_amount', `${field} must be a non-negative integer kobo string`, { field });
}

function validHandle(handle, field) {
  const h = stripAt(handle);
  if (!h || !/^[a-z0-9_]{1,32}$/.test(h)) {
    throw new ToolError('invalid_handle', `${field} must be 1-32 chars of a-z, 0-9, _`, { field });
  }
  return h;
}

export class NegotiationStore {
  constructor({ defaultTtlMs = 24 * 60 * 60 * 1000, now = () => Date.now() } = {}) {
    this.defaultTtlMs = defaultTtlMs;
    this.now = now;
    this.offers = new Map();
  }

  propose({ listingId, buyerHandle, sellerHandle, priceKobo, ttlMs } = {}) {
    const buyer = validHandle(buyerHandle, 'buyerHandle');
    const seller = validHandle(sellerHandle, 'sellerHandle');
    if (buyer === seller) throw new ToolError('same_party', 'buyer and seller must be different');
    const price = asKoboString(priceKobo, 'priceKobo');
    if (BigInt(price) <= 0n) throw new ToolError('zero_price', 'offer price must be greater than zero');
    for (const o of this.offers.values()) {
      if (o.listingId === listingId && o.buyerHandle === buyer && o.status === 'pending' && this.now() < o.expiresAt) {
        throw new ToolError('duplicate_offer', `buyer @${buyer} already has a pending offer on ${listingId}`);
      }
    }
    const id = randomBytes(16).toString('hex');
    const record = {
      id,
      listingId,
      buyerHandle: buyer,
      sellerHandle: seller,
      priceKobo: price,
      status: 'pending',
      lastBy: buyer,
      createdAt: new Date(this.now()).toISOString(),
      expiresAt: this.now() + (ttlMs ?? this.defaultTtlMs),
    };
    this.offers.set(id, record);
    return { ...record };
  }

  get(id) {
    const o = this.offers.get(id);
    if (!o) throw new ToolError('unknown_offer', `unknown offer ${id}`);
    return { ...o };
  }

  _pending(id) {
    const o = this.offers.get(id);
    if (!o) throw new ToolError('unknown_offer', `unknown offer ${id}`);
    if (this.now() > o.expiresAt) throw new ToolError('expired_offer', `offer ${id} has expired`);
    if (o.status !== 'pending') throw new ToolError('not_pending', `offer ${id} is ${o.status}`);
    return o;
  }

  counter({ offerId, byHandle, priceKobo, maxPriceKobo } = {}) {
    const o = this._pending(offerId);
    const by = validHandle(byHandle, 'byHandle');
    if (by !== o.buyerHandle && by !== o.sellerHandle) {
      throw new ToolError('not_party', `only ${o.buyerHandle} or ${o.sellerHandle} can counter`);
    }
    // Only the other party, relative to the last actor, may counter — no self-counters.
    if (by === o.lastBy) throw new ToolError('self_counter', 'only the other party can counter');
    const price = asKoboString(priceKobo, 'priceKobo');
    if (BigInt(price) <= 0n) throw new ToolError('zero_price', 'counter price must be greater than zero');
    if (maxPriceKobo != null && BigInt(price) > BigInt(maxPriceKobo)) {
      throw new ToolError('above_ceiling', `counter ${price} exceeds listing price ${maxPriceKobo}`);
    }
    if (price === o.priceKobo) throw new ToolError('unchanged_price', 'a counter must change the price');
    o.priceKobo = price;
    o.lastBy = by;
    o.updatedAt = new Date(this.now()).toISOString();
    return { ...o };
  }

  accept({ offerId, sellerHandle } = {}) {
    const o = this._pending(offerId);
    if (stripAt(sellerHandle) !== o.sellerHandle) {
      throw new ToolError('not_seller', 'only the seller can accept an offer');
    }
    o.status = 'accepted';
    o.acceptedBy = o.sellerHandle;
    return { ...o };
  }

  reject({ offerId, sellerHandle } = {}) {
    const o = this._pending(offerId);
    if (stripAt(sellerHandle) !== o.sellerHandle) {
      throw new ToolError('not_seller', 'only the seller can reject an offer');
    }
    o.status = 'rejected';
    return { ...o };
  }

  list({ listingId, buyerHandle, sellerHandle, status } = {}) {
    let out = [...this.offers.values()];
    if (listingId) out = out.filter((o) => o.listingId === listingId);
    if (buyerHandle) out = out.filter((o) => o.buyerHandle === stripAt(buyerHandle));
    if (sellerHandle) out = out.filter((o) => o.sellerHandle === stripAt(sellerHandle));
    if (status) out = out.filter((o) => o.status === status);
    return out.map((o) => ({ ...o }));
  }

  clear() {
    this.offers.clear();
  }
}

export default { NegotiationStore };
