# OpenShop — Anchor rail (off-chain)

Minimal client for Anchor's sandbox API, ported from BuyChat's proven `AnchorProvider`.
This is the off-chain half of the fiat bridge: the chain records a non-transferable
receipt claim, while Anchor holds the segregated NGN.

## Files

- `anchor-client.mjs` — thin JSON:API client (`x-anchor-key` auth, integer-kobo amounts).
  Methods: `listBanks`, `createCustomer`, `verifyCustomer`, `createDepositAccount`,
  `getAccountNumber`, `getBalance`, `getCustomer`.
- `provision.mjs` — end-to-end wallet provisioning: customer → KYC (TIER_2) → deposit
  account → virtual NUBAN → balance.

## Run

```sh
# key lives in the repo-root .env (gitignored):
#   ANCHOR_API_KEY=picr7.…   ANCHOR_BASE_URL=https://api.sandbox.getanchor.co
node services/anchor/provision.mjs
```

## Verified against the sandbox (2026-11-27)

```
listBanks: 292 banks
customer  → 17957917687348-anc_ind_cst
KYC       → approved (TIER_2, instant)
account   → 17957917720012-anc_acc
NUBAN     → 2003370415
balance   → 0 kobo
```

## Notes / gaps

- **Auth + customer + KYC + account + NUBAN all work** with a funded sandbox org.
- The KYC verdict arrives via webhook (`customer.identification.approved`); the sandbox
  auto-approved on poll here, but production needs a registered webhook URL + HMAC-SHA1
  verification (see BuyChat `anchor.provider.ts` webhook notes) and an ngrok tunnel.
- Next step to complete the bridge: an **attestor** that watches inbound funding
  (re-query Anchor, never trust the webhook body) and mints the EIP-712 `FundsHeld`
  attestation the `ReceiptMirrorAdapter` requires before `EscrowVault.credit`.
