# OpenShop Mobile — AI, app, wallet

The Expo app in `mobile/` is the handset companion to the web client. It connects the three
pieces the rest of the repo already had separately:

1. **Your own AI** over MCP (no model embedded).
2. **The OpenShop system** — the indexer's balance + activity read API.
3. **The blockchain wallet** — WalletConnect, signing `createAgreement` directly.

```
 user's assistant (Claude / ChatGPT / local)
        │  MCP tools: parse → validate → prepare → confirm
        ▼
 services/mcp  ── returns sign link ──►  mobile app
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

## 1. Bring your own AI

The app never talks to a model provider and holds no model keys. It shows your MCP endpoint
and accepts the **sign link** your assistant returns after you approve a prepared deal.

- **MCP endpoint** is `EXPO_PUBLIC_MCP_URL` (default `http://localhost:3011/mcp`).
  - Desktop/local: `node services/mcp/run.mjs` or `npx -y @openshop/mcp`.
  - Hosted: `services/mcp/http.mjs` behind TLS with `OPENSHOP_AGENT_TOKEN`.
- **Share setup** uses the native share sheet so the endpoint can be moved to another
  device/chat.
- **Sign link**: paste the link (`https://…/deal/new#<payload>`) or open a deep link.

### Deep links

`app.json` sets `"scheme": "openshop"`. Supported forms:

```
openshop://sign#<base64url>
openshop://sign?sign=<base64url>
https://<web-host>/deal/new#<base64url>     (paste, or universal link once configured)
<base64url>                                  (raw payload fallback)
```

The payload lives in the fragment (`#`), not the query string, so it stays out of server logs
and referrers. HTTPS universal links need an associated-domain file on the web host — that is
a deployment step, not something the app can grant itself. Pasting always works.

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
EXPO_PUBLIC_MCP_URL=http://localhost:3011/mcp
EXPO_PUBLIC_WEB_URL=https://openshop.ng
# Optional chain override (defaults = Base Sepolia 84532 + sepolia.base.org): 
# EXPO_PUBLIC_CHAIN_ID=31337 
# EXPO_PUBLIC_RPC_URL=http://192.168.1.20:8545   # local anvil via LAN IP 
```

On a physical device `localhost` is the phone itself. Use your machine's LAN IP for the
indexer and MCP endpoint, or a tunnel/hosted URL. Contract addresses stay in
`mobile/src/contracts.ts`; `CONTRACTS.escrow` must equal the MCP's `ESCROW_ADDRESS` or the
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

`npm run check` boots the actual MCP agreement session offline, decodes its `signUrl` with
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
