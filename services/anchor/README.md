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

## Fixed-IP tunnel (sandbox IP allowlist)

Anchor's sandbox (and production) may restrict API access to a fixed set of whitelisted
source IPs. When the caller's egress IP isn't on that allowlist, route Anchor traffic
through a SOCKS/HTTP proxy whose exit IP *is* whitelisted.

The client already supports this — no code change needed. `anchor-client.mjs` reads the
`ANCHOR_PROXY` env var in `proxyDispatcher()` and attaches it as a
`dispatcher` to every `fetch` call:

```js
// anchor-client.mjs (proxyDispatcher) — used by the `request()` helper on every call.
function proxyDispatcher() {
  const proxy = envVar('ANCHOR_PROXY');
  if (!proxy) return undefined;
  return new SocksProxyAgent(proxy);
}
```

The `socks-proxy-agent` dependency is already pinned in `services/package.json`
(`socks-proxy-agent@8.0.5`).

### Usage

1. Open an SSH SOCKS5 tunnel from the app host to a machine whose IP is on the Anchor
   allowlist:

   ```sh
   ssh -D 1080 -N user@whitelisted-server
   ```

2. Point the client at the tunnel and run as usual:

   ```sh
   ANCHOR_PROXY=socks5h://127.0.0.1:1080 node services/anchor/provision.mjs
   ```

   `socks5h://` performs DNS resolution through the proxy (so the tunnel's exit IP is
   the one Anchor sees); `socks5://` resolves locally. For an HTTP CONNECT proxy, use
   `http://host:port` instead.

### Notes

- The proxy only affects Anchor API requests. Webhook **delivery** is inbound and is a
  separate concern: register the webhook URL with Anchor and expose it via a stable,
  TLS-terminated endpoint (e.g. an ngrok tunnel, as noted below).
- The dispatcher is attached only when `ANCHOR_PROXY` is set; with it unset the client
  talks to `ANCHOR_BASE_URL` directly with no behavioural change.

## Notes / gaps

- **Auth + customer + KYC + account + NUBAN all work** with a funded sandbox org.
- The KYC verdict arrives via webhook (`customer.identification.approved`); the sandbox
  auto-approved on poll here, but production needs a registered webhook URL + HMAC-SHA1
  verification (see BuyChat `anchor.provider.ts` webhook notes) and an ngrok tunnel.
- Next step to complete the bridge: an **attestor** that watches inbound funding
  (re-query Anchor, never trust the webhook body) and mints the EIP-712 `FundsHeld`
  attestation the `ReceiptMirrorAdapter` requires before `EscrowVault.credit`.
