// OpenShop listings — deterministic, off-chain store behind the OpenCode plugin.
//
// A listing is a seller's offer: title, price (kobo, integer), kind, terms.
// Anti-cheat rules (enforced here, not by the model):
//   - price must be > 0 and a kobo integer string — never a float.
//   - once a listing is active its price is locked; only the seller can unlist.
//   - one active listing per (seller, title) — no duplicate listings.
//   - buy requires an active listing; the price is read from the stored listing,
//     never from the model, so a confirm cannot change the price.

import { randomBytes } from 'node:crypto';
import { ToolError, DEAL_KINDS } from './tools.mjs';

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

export class ListingStore {
  constructor({ now = () => Date.now() } = {}) {
    this.now = now;
    this.listings = new Map();
  }

  create({ sellerHandle, title, priceKobo, kind = 'sale', terms = '' } = {}) {
    const seller = validHandle(sellerHandle, 'sellerHandle');
    if (typeof title !== 'string' || !title.trim()) {
      throw new ToolError('invalid_title', 'title is required');
    }
    const price = asKoboString(priceKobo, 'priceKobo');
    if (BigInt(price) <= 0n) throw new ToolError('zero_price', 'priceKobo must be greater than zero');
    const k = String(kind ?? 'sale').toLowerCase();
    if (!DEAL_KINDS.includes(k)) {
      throw new ToolError('invalid_kind', `kind must be one of ${DEAL_KINDS.join(', ')}`, { field: 'kind' });
    }
    const id = randomBytes(16).toString('hex');
    const record = {
      id,
      sellerHandle: seller,
      title: title.trim(),
      priceKobo: price,
      kind: k,
      terms: typeof terms === 'string' ? terms : '',
      status: 'active',
      createdAt: new Date(this.now()).toISOString(),
    };
    for (const l of this.listings.values()) {
      if (l.status === 'active' && l.sellerHandle === seller && l.title.toLowerCase() === record.title.toLowerCase()) {
        throw new ToolError('duplicate_listing', `seller @${seller} already has an active listing "${record.title}"`);
      }
    }
    this.listings.set(id, record);
    return { ...record };
  }

  get(id) {
    const l = this.listings.get(id);
    if (!l) throw new ToolError('unknown_listing', `unknown listing ${id}`);
    return { ...l };
  }

  list({ sellerHandle, status } = {}) {
    let out = [...this.listings.values()];
    if (sellerHandle) out = out.filter((l) => l.sellerHandle === stripAt(sellerHandle));
    if (status) out = out.filter((l) => l.status === status);
    return out.map((l) => ({ ...l }));
  }

  unlist({ id, sellerHandle } = {}) {
    const l = this.listings.get(id);
    if (!l) throw new ToolError('unknown_listing', `unknown listing ${id}`);
    if (l.status !== 'active') throw new ToolError('not_active', `listing ${id} is ${l.status}`);
    if (stripAt(sellerHandle) !== l.sellerHandle) {
      throw new ToolError('not_seller', 'only the listing seller can unlist');
    }
    l.status = 'unlisted';
    return { ...l };
  }

  markSold(id) {
    const l = this.listings.get(id);
    if (!l) throw new ToolError('unknown_listing', `unknown listing ${id}`);
    if (l.status !== 'active') throw new ToolError('not_active', `listing ${id} is ${l.status}`);
    l.status = 'sold';
    return { ...l };
  }

  clear() {
    this.listings.clear();
  }
}

export default { ListingStore };
