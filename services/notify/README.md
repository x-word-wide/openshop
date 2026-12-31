# OpenShop Notifications

Notification service for OpenShop — maps on-chain events to user-facing notifications.

## Architecture

- **Pure core** (`notify.mjs`) — event mapping, recipient resolution, preference gating. No I/O, trivially testable.
- **JSON store** (`store.mjs`) — replayable JSON ledger for v1 (same pattern as the indexer). Production swaps in Postgres.
- **HTTP server** (`server.mjs`) — dependency-free HTTP API over the store.
- **Run entry** (`run.mjs`) — serves the API.

## Notification Types

Notifications are mapped from on-chain events:

| Surface | Event | Notification Type | Category |
|---------|-------|-------------------|----------|
| escrow | Created | escrow_created | deals |
| escrow | Funded | escrow_funded | money |
| escrow | MilestoneReleased | milestone_released | money |
| escrow | Disputed | dispute_raised | deals |
| escrow | Resolved | dispute_resolved | deals |
| escrow | HoldbackReleased | holdback_released | money |
| kyc | KycSet | kyc_set | identity |
| kyc | AccountLinked | account_linked | identity |
| policy | KeyGranted | agent_key_granted | agent |
| policy | KeyRevoked | agent_key_revoked | agent |
| policy | PrincipalFrozen | principal_frozen | agent |
| task | TaskPosted | task_posted | deals |
| task | TaskAccepted | task_accepted | deals |
| task | Completed | task_completed | deals |
| task | TaskDisputed | task_disputed | deals |
| task | TaskResolved | task_resolved | deals |
| rental | BookingCreated | rental_created | deals |
| rental | BookingFunded | rental_funded | money |
| rental | Returned | rental_returned | deals |
| subscription | SubscriptionCreated | subscription_created | deals |
| subscription | SubscriptionCancelled | subscription_cancelled | deals |
| swap | SwapCreated | swap_created | deals |
| swap | SwapCompleted | swap_completed | deals |
| foodbarn | Funded | foodbarn_funded | money |
| foodbarn | Dispatched | foodbarn_dispatched | deals |
| foodbarn | Refunded | foodbarn_refunded | money |
| reputation | Staked | stake_staked | money |
| reputation | Slashed | stake_slashed | money |
| approval | Requested | approval_requested | agent |
| approval | Confirmed | approval_confirmed | agent |
| approval | Rejected | approval_rejected | agent |
| approval | Expired | approval_expired | agent |

## Categories

- **deals** — escrow lifecycle, milestones, disputes
- **money** — funding, releases, refunds
- **agent** — agent key grants/revokes, approvals
- **identity** — KYC, account linking
- **system** — protocol config, general

## Preferences

Users can mute categories. Default: all enabled.

```json
{
  "deals": true,
  "money": true,
  "agent": true,
  "identity": true,
  "system": true
}
```

## API

| Route | Method | Description |
|-------|--------|-------------|
| `/healthz` | GET | Health check |
| `/api/v1/notifications/:address` | GET | List notifications (query: `limit`, `unreadOnly`) |
| `/api/v1/notifications/:address/unread-count` | GET | Unread count |
| `/api/v1/notifications/:address/read-all` | POST | Mark all as read |
| `/api/v1/prefs/:address` | GET | Get preferences |
| `/api/v1/prefs/:address` | PUT | Set preferences |
| `/api/v1/ingest` | POST | Ingest event (from indexer or the embedded host) and push to registered devices |
| `/api/v1/push-token/:address` | GET | List device push tokens |
| `/api/v1/push-token/:address` | PUT | Register an Expo push token (`{ token }`, max 5 per address) |
| `/api/v1/push-token/:address` | DELETE | Remove a push token |

Push delivery goes to Expo's push service (`https://exp.host/--/api/v2/push/send`) for every
registered device of a recipient whose category is not muted. It is best-effort: a push failure
never fails ingest.

## Run

```sh
# Serve the notification API
node services/notify/run.mjs

# Custom port
NOTIFY_PORT=3015 node services/notify/run.mjs
```

## Test

```sh
node services/notify/notify.test.mjs
node services/notify/server.test.mjs   # push-token registry + approval push delivery
```

## Integration

The indexer should call `POST /api/v1/ingest` for each event it indexes. The web app polls the notification API for the connected wallet address.
