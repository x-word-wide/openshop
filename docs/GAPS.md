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
| Wallet sign-in | ✅ | The always-available method. `SignInModal` connects with wagmi (injected/EIP-6963 MetaMask + WalletConnect fallback); `WalletMenu` handles account/network/copy/disconnect. |
| Passkey sign-in | 🔴 | `web/lib/passkey.ts` does client-side WebAuthn crypto only (create credential + sign UserOp). **No submission path**: no bundler, no factory deployed, no account-creation call. Dead end until deploy gate #1 clears. Marked "soon" in the UI. |
| Google sign-in | 🟡 | **Wired** to `services/auth/http.mjs` (`web/lib/auth.ts` → `/auth/oauth/start` → redirect → callback → session). Blocked only on `GOOGLE_CLIENT_ID`/`SECRET` (server reports "not configured" → UI shows "soon"). |
| Telegram sign-in | 🟡 | **Wired** — official Login Widget embedded when `NEXT_PUBLIC_TELEGRAM_BOT` is set; widget callback → `/auth/telegram/verify` (HMAC) → session. Blocked on `TELEGRAM_BOT_TOKEN` (server) + bot username (client). |
| Email sign-in | 🟡 | **Wired** — OTP request/verify form in the modal → `/auth/otp/request` + `/auth/otp/verify` → session. Blocked on an email delivery provider (server-side `deliver`). |
| Phone sign-in | 🟡 | **Wired** — phone input is normalized in any common format (local `0803…`, `+234…`, `00…`, `tel:`) client- and server-side; `/auth/otp/request` delivers via Termii (`TERMII_API_KEY`, DND→generic cascade) and returns the normalized destination. Needs `TERMII_API_KEY` on the server. |
| Session management | 🟡 | Auth server issues/revokes opaque sessions (in-memory store); web stores the token in `sessionStorage` and consumes the OAuth redirect (`AuthRedirectHandler`). Production should move to httpOnly cookies + a persistent store. |
| Replay + rate limiting | ✅ | Server-side: single-use OAuth state, single-use OTP challenges, replay-nonce cache, per-IP + per-destination rate limits (tested). |
| Account binding | 🔴 | A verified identity (`sub` / Telegram `id` / phone) must be bound to a session key via `PolicyAdapter` (relayer-signed). Not implemented on any surface. Depends on factory + bundler (deploy gate #1). |

**Net:** all six methods now have a real path. Wallet works today; the other five light up
as credentials/providers land (the UI degrades to "soon — not configured" per method, and
shows an offline notice if the auth server isn't running). The remaining hard gate is
account binding (deploy gate #1).

### 1.2 Mobile (`mobile/`)

| Item | State | Detail |
|---|---|---|
| Phase A passkey (device key in SecureStore + biometric gate) | ✅ shipped | `mobile/src/lib/wallet.tsx` — 4-method adapter (passkey Phase A, MetaMask, Trust, WalletConnect QR). |
| Phase B passkey (true WebAuthn smart account) | 🔴 deferred | Requires: factory + paymaster deployed on Base Sepolia (not in the deploy broadcast), a bundler service, and an `initializeAccountWithPasskey` path in `OpenShopAccount` (today `setPasskey` is `onlyOwner` — no self-service init). |
| Deep links | ✅ | `+native-intent` routes `openshop://sign#…` and `https://buychat.ng/deal/new#…` to the approval card with the payload pre-verified; notification taps (including cold start) open the same card. AASA served at `web/public/.well-known/apple-app-site-association`; Android App Link still needs the signing-cert `assetlinks.json`. |
| Uncommitted work | 🔴 | The entire mobile rebuild is untracked/modified in git (`?? mobile/src/`, `M mobile/app.json`, `D mobile/App.tsx`, …). Last commit `1d00ee8` predates it. |

### 1.3 Services (`services/auth/`)

| Item | State | Detail |
|---|---|---|
| OAuth PKCE + state + Google ID-token verify | ✅ | `oauth.mjs`, tested. |
| Telegram HMAC verify | ✅ | `telegram.mjs`, tested. |
| OTP mint/verify (salted hash, TTL, timing-safe) | ✅ | `otp.mjs`, tested. |
| HTTP server exposing the above | ✅ | `services/auth/http.mjs` (added this pass): OAuth start/callback, Telegram verify, OTP request/verify, session issuance/revocation. Tested (`http.test.mjs`). |
| Session store / issuance | ✅ | In-memory opaque-token store (swap for Redis in production). |
| Replay-nonce tracking + rate limiting | ✅ | Single-use OAuth state + OTP challenges, replay-nonce cache, per-IP + per-destination fixed-window limits (tested). |
| OTP delivery (phone SMS) | ✅ | Promoted from BuyChat: Termii `/api/sms/send`, bare-digit recipient, `dnd`→`generic` cascade, 10s timeout, errors surface as 502. Configure `TERMII_API_KEY` (sender defaults `BuyChat`); without it the server logs `sms:log-only`. Email still log-only until an email provider is configured. |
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
| Embedded OpenCode host | ✅ | `services/opencode/` — `@opencode/sdk` in-process, Node >= 24. |
| Agent session keys via PolicyAdapter | ✅ on-chain | Caps/expiry/kill-switch/allow-list/recovery-freeze all implemented + tested. |
| Agent ↔ account binding UX | 🟡 | `docs/AGENT.md` covers config; no in-app flow that lets a user grant an agent a session key from a signed-in session. |

### 1.6 Admin / management

| Item | State | Detail |
|---|---|---|
| On-chain `AdminRegistry.sol` | ✅ | Central registry holding `DEFAULT_ADMIN_ROLE` on managed contracts; `SUPER_ADMIN_ROLE` + `ADMIN_ROLE`; whitelist-gated role management; 14 tests. |
| Deploy wiring | ✅ | `script/Deploy.s.sol` `_wireAdminRegistry` grants `DEFAULT_ADMIN` on managed contracts + whitelists operational roles; verified end-to-end on anvil. |
| Admin HTTP service | ✅ | `services/admin/http.mjs` + `chain.mjs` — introspection + prepared-tx actions (server never holds keys; caller signs); 13-section test suite; `npm run admin:http` (port 3013). |
| Web admin surface | ✅ | `web/components/surfaces/AdminSurface.tsx` — registry introspection, role management, managed-contracts table; mounted as an "admin" tab in `AppShell`. |
| ABI export | ✅ | `scripts/export-abis.mjs` exports `AdminRegistry.json` to `web/abi/` + `mobile/abi/`; `web/lib/contracts.ts` wires the address via `NEXT_PUBLIC_ADMIN_REGISTRY`. |
| Admin auth/credentials | 🟡 | The service validates the caller's on-chain authority and returns calldata for the caller to sign; there is no separate admin login/session layer yet (relies on wallet authority). |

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
| Contracts (all) | ✅ | 291 forge tests passing (unit + fuzz + invariant + handler-based). Anti-stuck gap fixes landed 2026-12-24: `cancelUnfunded` TTL sweep (#1), pull-based `claimRefund` on buyer-wins disputes (#3), unfunded-TTL clock via `Agreement.createdAt`; indexer projections extended for `RefundDue`/`RefundClaimed`/`Cancelled` and web/mobile render `CANCELLED`. Keeper dependency (#2) still open — see §7. |
| Services (all) | ✅ | `services/package.json` test script covers indexer, rail, auth, ipfs, paystack, anomaly, mcp, chat. |
| Rail adapters (GH/KE) | 🔒 | `services/rail/gh.mjs`, `ke.mjs` are scaffolds returning `PROVIDER_NOT_CONFIGURED`. Need licensed PSP + credentials. |
| KYC / invites (`web/.../InvitePanel.tsx`) | ✅ | **Wired**: Anchor's BVN KYC (TIER_2) → on-chain KYCRegistry via `services/kyc/anchor-bridge.mjs`. Webhook receiver (`services/webhook/run.mjs`) dispatches to the bridge; mapping store (`services/kyc/kyc-mapping.mjs`) links Anchor customerId → smart account. Invite buttons enabled (off-chain invite API pending). |
| Anchor (NGN checkout) | 🟡 | Sandbox accounts funded; API key is external. |
| Audits + counsel | 🔒 | Hard gate before mainnet. `docs/AUDIT-ENGAGEMENT.md` is the hand-off brief. |
| Mobile rebuild commit | 🔴 | Uncommitted (see §1.2). |

---

## 4. What this pass fixed (local, no external gates)

1. **`services/auth/http.mjs`** — HTTP server exposing the auth primitives: OAuth
   start/callback (Google), Telegram verify, OTP request/verify, session issuance +
   revocation, replay-nonce cache, per-IP + per-destination rate limits. Modeled on
   `services/mcp/http.mjs`.
2. **`services/auth/http.test.mjs`** — end-to-end server tests (wired into `npm test`).
3. **`web/lib/auth.ts` + `web/components/SignInModal.tsx`** — the five dead sign-in
   methods now have real client paths (Google redirect, Telegram Login Widget, email/phone
   OTP form) against the auth server, with graceful "soon — not configured" / offline
   states. `web/components/AuthRedirectHandler.tsx` consumes the OAuth callback redirect.
4. **`README.md`** — broken doc references removed/redirected.
5. **`docs/GAPS.md`** — this file.
6. **Mobile rebuild committed** (was entirely untracked).
7. **Admin system** — central `AdminRegistry.sol` contract (SUPER_ADMIN + ADMIN roles,
   whitelist-gated role management on 12 operational contracts), deployed + wired in
   `script/Deploy.s.sol` (grants DEFAULT_ADMIN on managed contracts, whitelists operational
   roles). Off-chain admin service (`services/admin/http.mjs` + `chain.mjs`) with
   introspection + prepared-tx actions (server never holds keys; caller signs with their own
   wallet). Web admin surface (`web/components/surfaces/AdminSurface.tsx`) mounted in the app
   shell: registry introspection, role management UI, managed contracts table. 14 forge tests
   + 13 service test sections all passing.
8. **KYC integration** — Anchor BVN (TIER_2) → on-chain KYCRegistry bridge:
   - `services/kyc/anchor-bridge.mjs` — derives nullifier from BVN, writes to chain
   - `services/kyc/kyc-mapping.mjs` — maps Anchor customerId → smart account (30-day TTL)
   - `services/kyc/register.mjs` — HTTP endpoint for registering the mapping during wallet provisioning
   - `services/webhook/run.mjs` — wires webhook receiver to the bridge (looks up account, processes verdict)
   - `web/components/surfaces/shop/InvitePanel.tsx` — invite buttons enabled (off-chain API pending)
   - All tests passing (17 test files including new KYC mapping + register tests).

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
| ~~KYC provider decision~~ | ~~Invite/KYC flow~~ — **Resolved + wired**: Anchor BVN (TIER_2) → on-chain KYCRegistry. Bridge + mapping store + webhook runner + register endpoint all shipped. Invite buttons enabled. Remaining: off-chain invite API (when deal invites are implemented). |

## 6. Recommended order of attack

1. Deploy factory + paymaster (unblocks the whole passkey path).
2. Stand up a bundler (Pimlico/Biconomy or self-host).
3. Add `initializeAccountWithPasskey` to `OpenShopAccount` + factory support.
4. Provide credentials for the auth server (`GOOGLE_CLIENT_ID`/`SECRET`,
   `TELEGRAM_BOT_TOKEN` + `NEXT_PUBLIC_TELEGRAM_BOT`, email/SMS delivery provider) — the
   server and web client are already wired; then move sessions to httpOnly cookies + a
   persistent store for production.
5. Commit the mobile rebuild; verify passkey + deep links on device. *(rebuild committed
   this pass; on-device verification still pending)*
6. Decide the shared design language (or formally split web/mobile tokens).
7. Audits + counsel before mainnet.

---

## 7. Anti-stuck escrow fixes (2026-12-24) — landed locally, keeper still open

The "what if a party never releases / never funds?" audit (§ conversation 2026-12-23) found
three concrete gaps in `EscrowVault`; #1 and #3 are fixed in code + tests:

| # | Gap | Fix | State |
|---|---|---|---|
| 1 | Created-but-never-funded agreements linger forever (no cancel path; Swap/Rental have one, Escrow didn't) | `Agreement.createdAt` clock + admin-tunable `unfundedTtl` (default 30d, 0 disables) + `cancelUnfunded(id)` — either party sweeps an expired NONE slot, clears any pre-funding `sellerHandle`, emits `Cancelled`. Terminal: moves NONE → `CANCELLED` (no funds ever credited, so nothing moves), so a late `credit` reverts and the sweep can't be replayed. | ✅ 5 new tests (`test/EscrowVault.t.sol`) |
| 3 | REFUNDED was status-only — value movement depended on an off-chain actor (mirror leg) showing up again | Buyer-wins dispute books `refundableOf[id] += fundedAmount − releasedAmount`, emits `Resolved` then `RefundDue`, and `claimRefund(id)` is a permissionless relay whose `RefundClaimed` event pins the buyer as recipient ("nothing due" reverts double-claims). Pull-based; exact kobo, no rounding. Indexer projects `RefundDue`/`RefundClaimed`/`Cancelled` into the agreement lifecycle (`refund-due` → `refunded`, `cancelled`). | ✅ 2 new tests + projection coverage (incl. event order) |
| 2 | Keeper dependency: `autoReleaseAfterWindow` + holdback release are permissionless-but-unkept; nobody pokes them | **Open.** Needs a small keeper service (or Gelato/Chainlink Automation) watching `autoReleaseAtOf()` and settled+window events. Events already exist for exactly this — cheap win when services get a daemon slot on the box. | 🔴 open |
| 4 | DISPUTED freeze has no timeout if UMA/OOv3 never resolves (`JurisdictionEscalationManager` exists but isn't wired to EscrowVault) | **Open** — wire jurors or add an escalation deadline once the oracle is live on Sepolia/mainnet (externally gated anyway). | 🔴 open |
| 5 | Uphold on a post-completion dispute (`resolvePostCompletionDispute` ruling 0) sets `holdbackForfeited`/`holdbackReleased` but books no pull credit for the raiser — settlement still relies on the off-chain leg reading `PostDisputeResolved` + `holdbackOf` | **Open** — needs a general payee credit (raiser may be buyer or seller) or a dedicated claim path, same pull pattern as `claimRefund`. | 🔴 open |
| 6 | Client action buttons for `cancelUnfunded` / `claimRefund` aren't wired in web/mobile yet (states + projections render; relay/keeper or `cast` can call them) | **Open** — small UI follow-up once action panels are extended. | 🔴 open |

Review notes (2026-12-24): first pass of #1/#3 had `cancelUnfunded` leave status NONE (so a late
`credit` could revive a "cancelled" slot), emitted `RefundDue` before `Resolved` (projection overwrote
`refund-due` with `resolved-buyer`), mixed up buyer-only vs relay semantics in `claimRefund`, and
lacked projection tests. All fixed in the follow-up commit: terminal `CANCELLED` enum value,
`Resolved`→`RefundDue` ordering (projection also tolerates out-of-order), explicit permissionless
relay with buyer pinned in `RefundClaimed`, projection tests incl. order + cancellation, and
web/mobile `CANCELLED` handling. Note `CANCELLED = 5` is appended to `IEscrowVault.Status` so prior
numeric values are unchanged; clients must map 5 → Cancelled.

Harness note (#5 from the audit): invariant suites run against `test/mocks/EscrowVaultHarness.sol`,
which intentionally models refund/cancel semantics the prod vault lacked at the time. Prod now has
real equivalents (`cancelUnfunded`, pull-based refunds), so harness-vs-prod drift shrank — keep both
in sync when touching money paths, and tell auditors the harness is a model, not a mirror.

---

## 8. BuyChat user recovery (2026-12-26) — landed locally

Returning BuyChat users get their profile back on OpenShop: prove the phone
number used on BuyChat (existing SMS OTP sign-in), then sign one challenge
message with the connected wallet. The auth service
(`services/auth/http.mjs` → `/restore/*`, store in `services/restore/store.mjs`)
binds the legacy profile to that wallet permanently (one wallet per profile;
suspended accounts refused). Web flow lives in `SignInModal` ("We found your
BuyChat profile" card) + a restored-profile chip in the wallet strip.

- **Source:** `~/BuyChatBackups/db/buychat_2026-12-02_0300.sql.gz` (newest local
  backup; the Dec 26 pull failed — prod host unreachable). Importer:
  `node scripts/import-buychat-profiles.mjs [dumpPath] [outPath]` → gitignored
  `services/data/buychat-profiles.json`; claims persist in
  `services/data/restore-claims.json`.
- **Imported (736 users):** 229 with verified phones (506 were guests), 51
  vendors, 49 businesses, 66 KYC-verified, 7 suspended. Fields: name/username,
  masked phone, city/state, tier, vendor/business names + logos, ratings.
- **Deliberately not imported:** custodial wallet/coin balances (existence flag
  only — 15 users need manual reconciliation), bank details, tax/RC numbers,
  exact GPS, addresses, sessions/tokens, messages, telemetry tables, listings/
  orders (phase 2: import as storefront entries + deal history view).
- **Privacy:** phones/emails stored only as SHA-256 hashes + masked display
  strings; lookup answers are masked and rate-limited.
- **Production prerequisites:** real SMS delivery provider for OTP (dev logs
  codes to stdout), `AUTH_HOST=0.0.0.0` + `NEXT_PUBLIC_AUTH_URL` set to the LAN/
  public host for phone browsers, newer backup pull once prod is reachable.

