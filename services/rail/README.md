# OpenShop — Rail adapters (build plan §4.8)

A common `RailAdapter` shape lets us add providers without touching escrow logic. The
interface is language-agnostic; the concrete clients live in `services/<rail>/`.

```
RailAdapter {
  railId: string;              // 'NG_ANCHOR', 'NG_PAYSTACK', 'GH_XXX'…
  countryCode: string;         // ISO 3166-1 alpha-2
  supportedAssets: string[];   // NGN, later cards/GHS/KES…
  createWallet(userId, kycRef): Promise<WalletRef>;       // Anchor NUBAN on verification
  getBalance(walletRef): Promise<Amount>;
  confirmInbound(reference): Promise<Settlement | null>;  // re-query, never webhook-only
  initiatePayout(walletRef, amount, bankRef): Promise<PayoutRef>;
  signFundsHeld(agreementId, amount, vaultRef): Promise<Eip712Attestation>;
  verifyWebhook(raw, sig): boolean;
  feesAndCaps(): FeeSchedule;
}
```

**Implemented:**

| railId | Client | Role |
|---|---|---|
| `NG_ANCHOR` | `services/anchor/anchor-client.mjs` | fiat-holding rail — NUBAN wallets, book transfers, EIP-712 `FundsHeld` attestation, HMAC-SHA1 webhook |
| `NG_PAYSTACK` | `services/paystack/paystack-client.mjs` | card rail — checkout + transfers, HMAC-SHA512 webhook |
| `GH_XXX` | `services/rail/gh.mjs` | **scaffold — licensed provider credentials required.** Provider-agnostic Ghana rail (GHS, integer pesewas). No licensed Ghanaian PSP wired yet; every method throws `PROVIDER_NOT_CONFIGURED` until `GH_RAIL_API_KEY` + a concrete client are injected via `createGhRail({ client })`. |
| `KE_XXX` | `services/rail/ke.mjs` | **scaffold — licensed provider credentials required.** Provider-agnostic Kenya rail (KES, integer cents; e.g. M-Pesa via a licensed PSP). No licensed Kenyan PSP wired yet; every method throws `PROVIDER_NOT_CONFIGURED` until `KE_RAIL_API_KEY` + a concrete client are injected via `createKeRail({ client })`. |

The registry is `services/rail/adapters.mjs` — it exports `ADAPTERS` (descriptors for all
four rails) and the pure `resolveRail(countryCode, assets)` routing helper.

**Rules (§4.8):**
- Launch is `NG_ANCHOR` only; `NG_PAYSTACK` is the card rail — it never becomes the
  fiat-holding rail for milestone escrow unless re-attested through the same adapter.
- Routing: both parties hold a matching `countryCode` badge → enabled local rail;
  otherwise USDC. Rail choice is recorded in the Agreement and pinned at creation.
- Each adapter gets its own caps, fee schedule and attestor set in `ProtocolConfig`.
