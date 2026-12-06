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
| `auth.test.mjs` | PKCE/state/HMAC/OTP invariants (`node auth.test.mjs`) |

## Security requirements (build plan §4.1)

- **OAuth**: `state` (CSRF) + PKCE `code_verifier`/`code_challenge` (S256). Bind `state` to
  the session; verify it timing-safe on the callback. Google ID tokens are checked for
  `aud`/`iss`/`exp`.
- **Telegram**: `hash` recomputed from the sorted `data_check_string` and compared
  timing-safe; `auth_date` must be fresh (default 24h).
- **Email/phone**: 6-digit codes stored as salted SHA-256, compared timing-safe, TTL 10 min.
- **Replay + rate limits**: the caller must add replay-nonce tracking and per-address rate
  limiting (build plan §4.1) — see `exchangeCode`/`verifyTelegramLogin` call sites.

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
