# OpenShop — social sign-in auth primitives (build plan §4.1)

Every sign-in method (passkey, Google, Telegram, email, phone) opens the **same ERC-4337
Smart Account** — the login is a key to the account, not the account itself, and no social
provider ever holds funds. The on-chain policy gate is `PolicyAdapter`, not the OAuth
provider.

| File | Role |
|---|---|
| `oauth.mjs` | CSRF `state` + PKCE (S256) + token exchange + Google ID-token verification |
| `telegram.mjs` | Telegram Login Widget HMAC-SHA256 verification (`SHA256(bot_token)` secret) |
| `otp.mjs` | salted-hash email/phone OTP mint/verify (never plaintext) |
| `http.mjs` | HTTP server exposing the primitives: OAuth start/callback, Telegram verify, OTP request/verify, session issuance/revocation, replay-nonce cache, per-IP + per-destination rate limits |
| `auth.test.mjs` | PKCE/state/HMAC/OTP invariants (`node auth.test.mjs`) |
| `http.test.mjs` | HTTP server end-to-end (`node auth/http.test.mjs`) |

## Running the server

```sh
GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… TELEGRAM_BOT_TOKEN=… \
AUTH_WEB_URL=https://app.example node services/auth/http.mjs
```

Endpoints (all JSON; CORS open):

| Endpoint | Method | Purpose |
|---|---|---|
| `/healthz` | GET | Liveness + which providers are configured |
| `/auth/oauth/start` | POST | Returns `{ authorizeUrl, state }` (PKCE S256, state stored server-side) |
| `/auth/oauth/callback` | GET | Exchanges `code`, verifies the Google ID token, issues a session, redirects to `AUTH_WEB_URL` |
| `/auth/telegram/verify` | POST | Verifies Login Widget `authData` (HMAC), issues a session |
| `/auth/otp/request` | POST | `{ channel: "email"\|"phone", destination }` → `{ challengeId }`; code delivered via injected `deliver` |
| `/auth/otp/verify` | POST | `{ challengeId, code }` → session (challenges are single-use, 10-min TTL) |
| `/auth/session` | GET | Bearer-token introspection |
| `/auth/logout` | POST | Revokes the bearer session |

Sessions are opaque 256-bit tokens (in-memory store; swap for Redis in production). The
session is a key to the account, not the account: binding a verified identity to a Smart
Account session key via `PolicyAdapter` remains the account SDK's job (deploy gate #1).

## Security requirements (build plan §4.1)

- **OAuth**: `state` (CSRF) + PKCE `code_verifier`/`code_challenge` (S256). Bind `state` to
  the session; verify it timing-safe on the callback. Google ID tokens are checked for
  `aud`/`iss`/`exp`.
- **Telegram**: `hash` recomputed from the sorted `data_check_string` and compared
  timing-safe; `auth_date` must be fresh (default 24h).
- **Email/phone**: 6-digit codes stored as salted SHA-256, compared timing-safe, TTL 10 min.
- **Replay + rate limits**: implemented in `http.mjs` — OAuth `state` is single-use
  (replay-safe), OTP challenges are single-use, a replay-nonce cache and per-IP /
  per-destination fixed-window rate limits guard the OTP endpoints.

## What's still external

- **Client IDs / secrets** — `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN`,
  and an email/SMS delivery provider. The code is complete; these credentials are not.
- **Account binding** — a verified identity (`sub` / Telegram `id` / phone) must be bound to
  a session key via `PolicyAdapter` (relayer-signed), then the passkey SDK
  (`web/lib/passkey.ts`) signs the UserOperations. This is the account SDK's job and depends
  on a deployed `OpenShopAccountFactory` + `PolicyAdapter` + a bundler RPC (deploy gate #1).
- **JWKS verification** — `verifyGoogleIdToken` uses Google's `tokeninfo` endpoint as the
  zero-crypto fallback; production should verify the RS256 `id_token` locally against JWKS
  with key rotation, audience, issuer and expiry checks.
