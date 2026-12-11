# OpenShop — Gap Audit (login/auth + design + everything else)

> Audit date: 2026-12-11. Scope: every surface — web client, mobile app, off-chain
> services, smart contracts, agent/MCP. Verified against the code in this repo, not the
> build plan's claims. Legend: ✅ done · 🟡 partial · 🔴 gap · 🔒 externally gated
> (needs credentials/deployments/audits we can't produce locally).

---

## 1. Login / auth

### 1.1 Web (`web/`)

| Item | State | Detail |
|---|---|---|
| Wallet sign-in (RainbowKit) | ✅ | The only wired method. `SignInModal` opens the RainbowKit connect modal. |
| Passkey sign-in | 🔴 | `web/lib/passkey.ts` does client-side WebAuthn crypto only (create credential + sign UserOp). **No submission path**: no bundler, no factory deployed, no account-creation call. Dead end until deploy gate #1 clears. |
| Google sign-in | 🔴 | Button disabled. Primitives exist (`services/auth/oauth.mjs`: state+PKCE+token exchange+ID-token verify) but **no HTTP server exposes them** and no client IDs configured. |
| Telegram sign-in | 🔴 | Button disabled. `services/auth/telegram.mjs` HMAC verification complete + tested; no server, no `TELEGRAM_BOT_TOKEN`. |
| Email sign-in | 🔴 | Button disabled. `services/auth/otp.mjs` mint/verify complete + tested; no delivery provider, no server. |
| Phone sign-in | 🔴 | Same as email; no SMS provider. |
| Session management | 🔴 | No session store, no cookie/JWT issuance, no replay-nonce tracking, no rate limiting anywhere in `web/`. `web/app/` has **no `api/` directory** — zero auth API routes exist. |
| Account binding | 🔴 | A verified identity (`sub` / Telegram `id` / phone) must be bound to a session key via `PolicyAdapter` (relayer-signed). Not implemented on any surface. Depends on factory + bundler (deploy gate #1). |

**Net:** 5 of 6 sign-in methods are disabled buttons. The crypto primitives are done and
tested; the missing layer is (a) an HTTP server exposing them, (b) session issuance,
(c) account binding, (d) credentials.

### 1.2 Mobile (`mobile/`)

| Item | State | Detail |
|---|---|---|
| Phase A passkey (device key in SecureStore + biometric gate) | ✅ shipped | `mobile/src/lib/wallet.tsx` — 4-method adapter (passkey Phase A, MetaMask, Trust, WalletConnect QR). |
| Phase B passkey (true WebAuthn smart account) | 🔴 deferred | Requires: factory + paymaster deployed on Base Sepolia (not in the deploy broadcast), a bundler service, and an `initializeAccountWithPasskey` path in `OpenShopAccount` (today `setPasskey` is `onlyOwner` — no self-service init). |
| Deep links | 🟡 | Implemented but unverified on device (per `mobile/DESIGN-AND-AUTH-PLAN.md` §11). |
| Uncommitted work | 🔴 | The entire mobile rebuild is untracked/modified in git (`?? mobile/src/`, `M mobile/app.json`, `D mobile/App.tsx`, …). Last commit `1d00ee8` predates it. |

### 1.3 Services (`services/auth/`)

| Item | State | Detail |
|---|---|---|
| OAuth PKCE + state + Google ID-token verify | ✅ | `oauth.mjs`, tested. |
| Telegram HMAC verify | ✅ | `telegram.mjs`, tested. |
| OTP mint/verify (salted hash, TTL, timing-safe) | ✅ | `otp.mjs`, tested. |
| HTTP server exposing the above | 🔴 | **None exists.** Primitives are library-only. (Fixed in this pass: `services/auth/http.mjs`.) |
| Session store / issuance | 🔴 | No session store. (Fixed in this pass: in-memory session store with opaque tokens.) |
| Replay-nonce tracking + rate limiting | 🔴 | Called out in `services/auth/README.md` as the caller's job; not implemented. (Fixed in this pass: nonce replay cache + per-IP rate limit in the server.) |
| OTP delivery (email/SMS) | 🔒 | No provider. Server accepts an injected `deliver` fn; production needs a provider + credentials. |
| Google/Telegram credentials | 🔒 | `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, `TELEGRAM_BOT_TOKEN` not set. |
| JWKS (local RS256 verify) | 🟡 | Uses Google `tokeninfo` fallback; production should verify locally with key rotation. |

### 1.4 Contracts (`src/`)

| Item | State | Detail |
|---|---|---|
| `OpenShopAccount` P-256 passkey signer | ✅ | `passkeyX`/`passkeyY`, `PasskeySignature`, Daimo P256 verification — tested (261 forge tests). |
| Passkey self-service init | 🔴 | `setPasskey`/`clearPasskey` are `onlyOwner`. No `initializeAccountWithPasskey` path — a user cannot claim their own account with a passkey. |
| `OpenShopAccountFactory` + `OpenShopPaymaster` deployment | 🔴 | Present in `script/Deploy.s.sol` (lines 97–98) but **not in the Base Sepolia broadcast**. Deploy gate #1. |
| Bundler service | 🔒 | No bundler RPC configured anywhere. Required for any ERC-4337 user op (passkey or sponsored). |

### 1.5 Agent / MCP

| Item | State | Detail |
|---|---|---|
| MCP server (stdio + HTTP) | ✅ | `services/mcp/` — bearer-token auth, CORS, tested. |
| Agent session keys via PolicyAdapter | ✅ on-chain | Caps/expiry/kill-switch/allow-list/recovery-freeze all implemented + tested. |
| Agent ↔ account binding UX | 🟡 | `docs/AGENT.md` covers config; no in-app flow that lets a user grant an agent a session key from a signed-in session. |

---

## 2. Design

| Item | State | Detail |
|---|---|---|
| Web design system | ✅ | `web/app/globals.css` + `web/tailwind.config.ts`: light/dark CSS variables, `#2450C8` accent, Geist typography. Coherent and implemented. |
| Mobile design system | ✅ | `#4C8DFF` accent, `#08090A` canvas, NativeWind. `mobile/DESIGN-AND-AUTH-PLAN.md` documents it. |
| Shared design language | 🔴 | Web and mobile use **different palettes and token systems** with no shared doc. Two products, one brand — needs a single source of truth (or an explicit "mobile is a distinct surface" decision). |
| Mobile tablet/landscape | 🔴 | Not supported (per plan §11). |
| Mobile passkey on-device | 🟡 | Shipped but unverified on real hardware. |
| Mobile deep links | 🟡 | Implemented, unverified. |
| README doc references | 🔴 | `README.md` points at `buychat/docs/superpowers/plans/openshop-full-build-plan.md` and `docs/superpowers/plans/openshop-ui-design.md` — **neither exists in this repo**. (Fixed in this pass.) |

---

## 3. Other surfaces

| Item | State | Detail |
|---|---|---|
| Contracts (all) | ✅ | 261 forge tests passing (unit + fuzz + invariant + handler-based). |
| Services (all) | ✅ | `services/package.json` test script covers indexer, rail, auth, ipfs, paystack, anomaly, mcp, chat. |
| Rail adapters (GH/KE) | 🔒 | `services/rail/gh.mjs`, `ke.mjs` are scaffolds returning `PROVIDER_NOT_CONFIGURED`. Need licensed PSP + credentials. |
| KYC / invites (`web/.../InvitePanel.tsx`) | 🔴 | "KYC not wired" comment; invite buttons disabled. Needs the auth session + a KYC provider decision. |
| Anchor (NGN checkout) | 🟡 | Sandbox accounts funded; API key is external. |
| Audits + counsel | 🔒 | Hard gate before mainnet. `docs/AUDIT-ENGAGEMENT.md` is the hand-off brief. |
| Mobile rebuild commit | 🔴 | Uncommitted (see §1.2). |

---

## 4. What this pass fixed (local, no external gates)

1. **`services/auth/http.mjs`** — HTTP server exposing the auth primitives: OAuth
   start/callback (Google), Telegram verify, OTP request/verify, session issuance +
   revocation, replay-nonce cache, per-IP rate limiting. Modeled on `services/mcp/http.mjs`.
2. **`services/auth/http.test.mjs`** — tests for the server (state/PKCE binding, replay,
   rate limit, OTP TTL, session lifecycle).
3. **`README.md`** — broken doc references removed/redirected.
4. **`docs/GAPS.md`** — this file.

## 5. What remains externally gated (cannot fix locally)

| Gate | Blocks |
|---|---|
| Factory + paymaster deployment to Base Sepolia | Passkey smart account (web + mobile Phase B), sponsored gas |
| Bundler RPC | Any ERC-4337 user op |
| `GOOGLE_CLIENT_ID`/`SECRET`, `TELEGRAM_BOT_TOKEN` | Social sign-in |
| Email/SMS delivery provider | Email + phone OTP sign-in |
| Licensed PSP (GH/KE) + credentials | Fiat rails |
| Anchor API key | NGN checkout production |
| Audits + counsel | Mainnet |
| KYC provider decision | Invite/KYC flow |

## 6. Recommended order of attack

1. Deploy factory + paymaster (unblocks the whole passkey path).
2. Stand up a bundler (Pimlico/Biconomy or self-host).
3. Add `initializeAccountWithPasskey` to `OpenShopAccount` + factory support.
4. Point `web/` SignInModal at `services/auth/http.mjs` (server now exists; needs
   credentials + a session-cookie strategy for the browser).
5. Commit the mobile rebuild; verify passkey + deep links on device.
6. Decide the shared design language (or formally split web/mobile tokens).
7. Audits + counsel before mainnet.
