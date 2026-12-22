# KYC Integration — Anchor BVN → On-Chain KYCRegistry

## Status: ✅ Fully Wired (Sandbox Mode Ready)

## What's Connected

### 1. Client → KYC Server
- **`web/lib/kyc.ts`** — client library for initiating KYC
- **`web/components/KycForm.tsx`** — UI form for BVN submission
- **`POST /kyc/initiate`** — endpoint that creates Anchor customer + calls verifyCustomer

### 2. KYC Server → Anchor
- **`services/kyc/http.mjs`** — KYC verifier server with `/kyc/initiate` endpoint
- **`services/anchor/anchor-client.mjs`** — Anchor API client (sandbox mode)
- Flow:
  1. Client submits BVN + dateOfBirth + gender + account
  2. Server creates Anchor customer
  3. Server calls `anchor.verifyCustomer(customerId, { bvn, dateOfBirth, gender })`
  4. Server registers mapping: `customerId → account` (30-day TTL)

### 3. Anchor → Webhook → On-Chain
- **`services/webhook/run.mjs`** — webhook runner that:
  1. Receives Anchor webhook (`customer.identification.approved`)
  2. Looks up account from mapping store
  3. Calls bridge to process verdict
- **`services/kyc/anchor-bridge.mjs`** — bridge that:
  1. Re-fetches customer from Anchor (authoritative)
  2. Extracts BVN
  3. Derives nullifier: `keccak256("bvn:" + bvn)`
  4. Writes to chain: `setKyc(nullifier, tier=2, countryCode="NG")`
  5. Links account: `linkAccount(account, nullifier)`
  6. Removes mapping after successful write

### 4. On-Chain KYCRegistry
- **`src/KYCRegistry.sol`** — soulbound KYC records
- Nullifier = hash of BVN (BVN never touches chain)
- Tier 2 = Anchor's TIER_2 (BVN verification)
- Country = "NG" (Nigeria)
- Account linked via `linkAccount(account, nullifier)`

## Environment Variables

### Required for KYC Server (`services/kyc/http.mjs`)
```bash
KYC_PORT=3014                    # default
KYC_HOST=127.0.0.1               # default
KYC_RPC_URL=http://localhost:8545  # or Base Sepolia RPC
KYC_REGISTRY=0x...               # deployed KYCRegistry address
KYC_VERIFIER_PRIVATE_KEY=0x...   # private key with VERIFIER_ROLE
ANCHOR_API_KEY=anc_...           # Anchor sandbox API key
```

### Required for Webhook Runner (`services/webhook/run.mjs`)
```bash
WEBHOOK_PORT=3006                # default
WEBHOOK_HOST=127.0.0.1           # default
ANCHOR_API_KEY=anc_...           # Anchor sandbox API key
ANCHOR_WEBHOOK_SECRET=...        # webhook signature secret
KYC_RPC_URL=http://localhost:8545
KYC_REGISTRY=0x...
KYC_VERIFIER_PRIVATE_KEY=0x...
```

### Required for Web Client
```bash
NEXT_PUBLIC_KYC_URL=http://localhost:3014  # default
```

## Running in Sandbox Mode

### 1. Start KYC Server
```bash
cd services
ANCHOR_API_KEY=anc_sandbox_... \
KYC_REGISTRY=0x... \
KYC_VERIFIER_PRIVATE_KEY=0x... \
node kyc/http.mjs
```

### 2. Start Webhook Runner
```bash
cd services
ANCHOR_API_KEY=anc_sandbox_... \
ANCHOR_WEBHOOK_SECRET=... \
KYC_REGISTRY=0x... \
KYC_VERIFIER_PRIVATE_KEY=0x... \
node webhook/run.mjs
```

### 3. Configure Anchor Webhook
In Anchor dashboard, set webhook URL to:
```
https://your-domain.com/webhook/anchor
```
Or for local testing, use a tunnel (ngrok, cloudflared):
```bash
ngrok http 3006
```

### 4. Test Flow
1. User connects wallet
2. User submits BVN via KycForm
3. Server creates Anchor customer + calls verifyCustomer
4. Anchor processes BVN (sandbox: instant, production: minutes)
5. Anchor fires webhook
6. Webhook runner links account on-chain
7. User's account is now KYC verified

## What's NOT Connected (Yet)

### 1. Invite API
- Invite buttons enabled but show alert
- No off-chain invite API exists
- Needs: deal invite endpoint + notification system

### 2. Production Deployment
- Services need to be deployed (not just local scripts)
- Need: process manager (pm2, systemd, Docker)
- Need: persistent mapping store (Redis, not in-memory)

### 3. Error Recovery
- If webhook fails, mapping expires after 30 days
- Need: retry mechanism + dead letter queue

### 4. Monitoring
- No metrics/logging for KYC flow
- Need: Prometheus metrics, structured logging

## Test Coverage

- ✅ `services/kyc/http.test.mjs` — KYC server endpoints (including initiate)
- ✅ `services/kyc/anchor-bridge.test.mjs` — bridge logic (11 test sections)
- ✅ `services/kyc/kyc-mapping.test.mjs` — mapping store (6 test sections)
- ✅ `services/kyc/register.test.mjs` — register endpoint (7 test sections)
- ✅ All 17 test files passing
- ✅ Web typecheck passing

## Security Notes

1. **BVN never touches chain** — only `keccak256("bvn:" + bvn)` is stored
2. **Soulbound** — once linked, account cannot be transferred to another nullifier
3. **Webhook is trigger, not proof** — bridge re-fetches from Anchor before writing
4. **Mapping TTL** — 30 days (enough time for Anchor to process)
5. **Idempotent** — re-running webhook with same customerId is safe (mapping removed after success)

## Next Steps for Production

1. Deploy services to production (Docker, pm2, or systemd)
2. Replace in-memory mapping store with Redis
3. Add retry mechanism for failed webhooks
4. Add monitoring + alerting
5. Implement invite API
6. Add rate limiting to `/kyc/initiate`
7. Add audit logging for all KYC operations