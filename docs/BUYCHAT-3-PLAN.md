# BuyChat 3.0 — Feature Port Plan

Port the product layer from buychat into OpenShop's on-chain-first architecture.
OpenShop already has the money layer (escrow vaults, KYC registry, smart accounts, MCP tools).
BuyChat has the product layer that makes it feel like a real marketplace.

**Design principle:** OpenShop's simple, efficient design — no bloat, no over-engineering.
Every feature must earn its place. Port patterns, not code. Adapt to on-chain reality.

---

## P0 — Ship First (blocking everything else)

### 1. Notifications
**Why:** Escrow releases, disputes, agent approvals all need to reach the user. Without this, nothing else works.

**What to port:**
- Notification service (`services/notify/`) — typed events, channel routing, preference gating
- Channels: in-app (web push), email (via existing auth OTP infra), SMS (Termii — provider-blocked but wire the interface)
- Preference system: per-category opt-in/out, quiet hours, daily caps
- Deep links: every notification opens the right screen
- Web UI: notification bell in AppShell, notification list page, preferences page

**OpenShop adaptation:**
- Events come from the indexer (on-chain events) + service actions (OTP, agent approvals)
- No Redis Streams — use the existing indexer event feed + a simple notification queue
- Store notifications in the indexer's JSON ledger (or Postgres later)
- Web push via service worker (no FCM for now — web-only)

**Files:**
- `services/notify/notify.mjs` — core notification engine
- `services/notify/channels.mjs` — channel adapters (email, SMS, web push)
- `services/notify/prefs.mjs` — preference resolution
- `services/notify/notify.test.mjs` — tests
- `web/app/notifications/page.tsx` — notification list
- `web/app/notifications/preferences/page.tsx` — preference UI
- `web/components/NotificationBell.tsx` — bell icon + unread count
- `web/lib/useNotifications.ts` — client hook

### 2. Order Lifecycle UI + Handover Codes + Confirm-Receipt
**Why:** The on-chain escrow is built but has no user-facing flow. Users can't see deal progress or release funds.

**What to port:**
- Order timeline (pending → funded → milestones → released → completed)
- Handover codes (QR + short code for physical handover)
- Confirm-receipt two-step release (arm → confirm)
- Deal detail page with timeline visualization

**OpenShop adaptation:**
- Timeline is derived from on-chain events (MilestoneReleased, Disputed, Resolved, etc.)
- Handover codes: generate off-chain, verify on-chain (or just display for physical handover)
- Confirm-receipt: the "arm → confirm" pattern maps to the existing claim-gated release

**Files:**
- `web/app/deal/[id]/page.tsx` — deal detail with timeline
- `web/components/deal/DealTimeline.tsx` — timeline visualization
- `web/components/deal/HandoverCode.tsx` — QR + code display
- `web/components/deal/ConfirmRelease.tsx` — two-step release UI
- `web/lib/deal-timeline.ts` — timeline state machine (pure, testable)

---

## P1 — Ship Second (trust + safety)

### 3. Trust Engine (off-chain behavioral)
**Why:** Complements on-chain ReputationStake. Gates who can transact.

**What to port:**
- Multi-dimensional trust scores (completion rate, dispute rate, response time)
- Trust gates: instant checkout eligibility, deposit multipliers
- Trust score display on profiles

**OpenShop adaptation:**
- Scores computed from indexer events (not Redis Streams)
- Simple EMA scoring, no signal bus
- Trust score is a read-only display + gate check

**Files:**
- `services/trust/trust.mjs` — score computation
- `services/trust/trust.test.mjs` — tests
- `web/components/TrustBadge.tsx` — trust score display
- `web/lib/useTrust.ts` — client hook

### 4. Agent Security Gate + Confirm UX
**Why:** OpenShop's MCP tools exist but have no in-app safety layer.

**What to port:**
- Security gate: deny-by-default for unknown tools, confirm-gate for money ops
- Preview → human tap → execute flow
- Audit log

**OpenShop adaptation:**
- Gate is server-side in the MCP server
- Confirm UX is a modal in the web app
- Audit log is a simple append-only file (or indexer event)

**Files:**
- `services/mcp/security-gate.mjs` — gate logic
- `services/mcp/security-gate.test.mjs` — tests
- `web/components/AgentConfirmModal.tsx` — confirm UI
- `web/lib/useAgentConfirm.ts` — client hook

### 5. Wallet + Withdrawal
**Why:** Money needs somewhere to go after escrow releases.

**What to port:**
- Wallet UI: balance, transactions, withdrawal
- Withdrawal flow: request → process → complete/fail
- Savings pockets (optional, P2)

**OpenShop adaptation:**
- Balance comes from the indexer (already exists)
- Withdrawal is an on-chain transaction (not off-chain ledger)
- No savings pockets for now

**Files:**
- `web/app/wallet/page.tsx` — wallet UI
- `web/components/wallet/WithdrawModal.tsx` — withdrawal flow
- `web/lib/useWallet.ts` — extend existing hook

---

## P2 — Ship Third (seller + disputes)

### 6. Vendor Dashboard
**Why:** Sellers need a surface.

**What to port:**
- Dashboard: revenue, orders, top products
- Product management: create/edit
- Earnings page: transactions, withdrawals

**OpenShop adaptation:**
- Data from indexer events
- Product management is off-chain (storefront content)

**Files:**
- `web/app/vendor/page.tsx` — dashboard
- `web/app/vendor/products/page.tsx` — product management
- `web/app/vendor/earnings/page.tsx` — earnings

### 7. Dispute Resolution UI
**Why:** Contracts exist, no UI.

**What to port:**
- Dispute filing UI
- Evidence submission
- Resolution display

**OpenShop adaptation:**
- Disputes are on-chain (EscrowVault.dispute)
- UI is a form + timeline

**Files:**
- `web/app/deal/[id]/dispute/page.tsx` — dispute filing
- `web/components/deal/DisputePanel.tsx` — dispute UI

---

## P3 — Nice-to-Have

### 8. Gamification
- XP/levels/badges/streaks
- Daily rewards

### 9. Social/Partnerships
- Mediated chat
- Referral + revenue-share

### 10. Discovery
- Recommendations
- Location-aware discovery

### 11. Support Tickets
- Ticket system with AI triage

### 12. Passkeys
- Passkey management UI (register, list, delete)

---

## Implementation Order

1. **Notifications** (P0) — start here
2. **Order Lifecycle UI** (P0) — after notifications
3. **Trust Engine** (P1) — after order lifecycle
4. **Agent Security Gate** (P1) — after trust
5. **Wallet + Withdrawal** (P1) — after agent gate
6. **Vendor Dashboard** (P2) — after wallet
7. **Dispute Resolution UI** (P2) — after vendor dashboard
8. **Gamification** (P3) — optional
9. **Social/Partnerships** (P3) — optional
10. **Discovery** (P3) — optional
11. **Support Tickets** (P3) — optional
12. **Passkeys** (P3) — optional

---

## Design Principles

- **On-chain is truth.** Never label anything "paid" before the on-chain event.
- **Integer kobo only.** Never floats, never decimal arithmetic in settlement paths.
- **Simple over clever.** Port patterns, not code. Adapt to OpenShop's architecture.
- **Test everything.** Every service module gets a `*.test.mjs` file.
- **No bloat.** Every feature must earn its place. If it's not useful, don't port it.

---

## Next Steps

1. Review this plan
2. Approve P0 (notifications + order lifecycle)
3. Start implementation
