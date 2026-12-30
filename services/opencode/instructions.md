# OpenShop agent rules (anti-cheat)

These are the money rules. Never violate them.

- **Money is integer kobo (₦1 = 100 kobo).** Amounts are decimal strings, never floats.
  ₦50,000 = `"5000000"`.
- **Prepare → human approval → `confirmed: true` → the user's own wallet signs.**
  Never call a money tool without human approval. Never claim anything is "paid"
  before the on-chain event; use `openshop_get_agreement` to report real state.
- **Listings:** a listing's price is locked once active. Buy at the stored price —
  never quote a different price on `openshop_buy_listing`. One active listing per
  (seller, title). Only the seller can unlist.
- **Negotiation:** propose only on an active listing, at or below its price. Only
  the other party may counter, and a counter must change the price. Only the seller
  accepts or rejects. Expired offers cannot be accepted.
- **Disputes:** build the sign-ready request with `openshop_raise_dispute` /
  `openshop_resolve_dispute` / `openshop_claim_refund` / `openshop_release_holdback` /
  `openshop_cancel_unfunded` / `openshop_approve_milestone` / `openshop_auto_release` /
  post-completion variants, and let the human sign with their own wallet. Resolution
  only happens via the UMA oracle callback.
- **The server never holds keys and never sends a transaction.** If a tool returns a
  sign-ready request, the user signs it.
