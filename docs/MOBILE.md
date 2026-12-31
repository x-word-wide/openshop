# OpenShop Mobile — AI, app, wallet

The Expo app in `mobile/` is the handset companion to the web client. It connects the three
pieces the rest of the repo already had separately:

1. **Embedded OpenCode agent** (host-configured model, in-process).
2. **The OpenShop system** — the indexer's balance + activity read API.
3. **The blockchain wallet** — WalletConnect, signing `createAgreement` directly.

```
 user's assistant (Claude / ChatGPT / local)
        │  OpenShop tools: parse → validate → prepare → confirm
        ▼
 services/opencode  ── returns sign link ──►  mobile app
                                          │ verify terms hash
                                          │ show kobo values
                                          ▼
                                    WalletConnect wallet
                                          │ createAgreement (no money moves)
                                          ▼
                                    EscrowVault on Base
                                          │ later: receipt-mirror credit
                                          ▼
                                    indexer projection ──► balance + activity
```

## 1. Built-in OpenCode agent

OpenCode is embedded in-process by the host (`services/opencode/run.mjs`, Node >= 24):
no server, no port, no model download. The host sets `OPENCODE_MODEL_ID` /
`OPENCODE_PROVIDER_ID` and API keys. The app accepts the **sign link** the agent returns
after you approve a prepared deal.

- **Host command** is shown in-app (`Account > OpenCode agent`) and can be shared via the
  native share sheet.
- **Sign link**: paste the link (`https://…/deal/new#<payload>`) or open a deep link.

### Deep links

`app.json` sets `"scheme": "openshop"`. Supported forms:

```
openshop://sign#<base64url>
openshop://sign?sign=<base64url>
https://buychat.ng/deal/new#<base64url>      (universal / App Link, or in-app "Open in app")
<base64url>                                  (raw payload fallback)
```

`app/+native-intent.tsx` intercepts incoming links (queue/initial and warm) and rewrites
them to `/account/agent?payload=<base64url>` so the approval card opens with the payload
pre-filled and verified; a link with a missing payload opens the recovery message instead
of a dead route. The web sign page also renders an **Open in app** button using the
`openshop://sign#…` scheme. Notification taps read the push payload's `appLink` (both warm
via listener and cold start via `getLastNotificationResponseAsync`) and route to the same
card.

The payload lives in the fragment (`#`), not the query string, so it stays out of server logs
and referrers. iOS universal links are declared with `associatedDomains` and served via
`web/public/.well-known/apple-app-site-association`. Android App Links need
`assetlinks.json` with the release signing SHA-256 fingerprint on the host; until that is
published, the custom scheme and pasted links always work.

### Approvals, Face ID and push notifications

A `prepare` link carries an `expiresAt` (5-minute approval window). The mobile approval card
shows a live countdown; when it hits zero the card switches to "Approval expired — ask your
AI to prepare it again" and disables signing. Signing is gated by Face ID / fingerprint
(`requireBiometric` in `src/lib/wallet.tsx`) immediately before the wallet writes
`createAgreement` — the same sheet covers passcode fallback.

When a wallet is connected the app registers its Expo push token with `services/notify`
as soon as the session connects (`EXPO_PUBLIC_NOTIFY_URL`, default `INDEXER_URL`) via
`src/lib/push.ts`. Tapping an approval notification opens the approval card with the
`appLink` payload loaded (warm or cold start). Host-side, `NOTIFY_URL` forwards approval
`requested` / `confirmed` / `rejected` / `expired` events to the same notification service.

## 2. Verification before any signature

The app does not trust the link. `src/agreement-link.ts` mirrors the server's canonical rule:

- re-derives `keccak256(toHex(JSON.stringify(canonicalize(draft))))`,
- checks it against both `request.args.termsHash` and `request.termsHash`,
- checks the link targets this build's `CONTRACTS.escrow`,
- checks buyer/seller addresses, distinct parties, fee bps, dispute window, milestone count,
  each milestone amount, and that milestones sum to `amountKobo`.

Any mismatch refuses to build a transaction. The connected wallet must be the buyer or seller;
the contract enforces the same rule.

Amounts are integer kobo end to end. `formatKobo` divides by `100n` — no floats, no rounding.

## 3. Signing

`Sign as buyer` / `Sign as seller` calls `createAgreement` through the existing WalletConnect
wallet client, waits for the receipt, and decodes the `Created` event. It then reads the
agreement back from the contract.

Signing **records terms only**. It moves no money. Funding arrives later through
`EscrowVault.credit` from the receipt mirror when a PSP payment lands, so the app never labels
an agreement "paid" before that event.

## 4. The main system (indexer)

`src/indexer.ts` reads `services/indexer/server.mjs`:

- `GET /api/v1/wallet/:address` → balance + activity for the connected wallet,
- `GET /api/v1/activity` → global feed,
- `GET /healthz` → scan progress.

The card shows spendable NGN, food pool, food-only credit, escrow-locked kobo, and recent
activity. It labels the figures as an indexer projection — the chain remains the source of
truth.

## 5. Configuration

Copy `mobile/.env.example` to `.env.local`:

```sh
EXPO_PUBLIC_INDEXER_URL=http://localhost:3007
EXPO_PUBLIC_WEB_URL=https://openshop.ng
# Optional chain override (defaults = Base Sepolia 84532 + sepolia.base.org): 
# EXPO_PUBLIC_CHAIN_ID=31337 
# EXPO_PUBLIC_RPC_URL=http://192.168.1.20:8545   # local anvil via LAN IP 
```

On a physical device `localhost` is the phone itself. Use your machine's LAN IP for the
indexer, or a tunnel/hosted URL. Contract addresses stay in
`mobile/src/contracts.ts`; `CONTRACTS.escrow` must equal the host's `ESCROW_ADDRESS` or the
app refuses the sign link. (`scripts/dev.sh` + `scripts/sync-local-addresses.mjs` keep both
sides on the same local-anvil deploy automatically.)

## 6. Run + verify

```sh
cd mobile
npm install
npx tsc --noEmit
npm run check          # sign-link parity against the real services/chat/tools.mjs
npx expo start         # dev server
npx expo run:ios       # WalletConnect needs a development build, not Expo Go
npx expo run:android
```

`npm run check` boots the actual agreement session offline, decodes its `signUrl` with
the app's decoder, and asserts hash parity, party roles, transaction args, and rejection of
tampered or wrong-escrow links.

## 7. Honest gates

- **Audit + Nigerian counsel** still gate real money. Do not call the escrow production-ready.
- **Universal links** need a hosted association file; the custom scheme and paste work now.
- **WalletConnect** needs a development/production build; Expo Go cannot load the native
  module reliably.
- **Unattended agent spending** inside `PolicyAdapter` needs a funded deploy, bundler glue and
  the audit. Today the human wallet signs every `createAgreement`.
- **Indexer** is a local JSON projection in development; production swaps the ledger for
  Postgres behind the same HTTP surface.
