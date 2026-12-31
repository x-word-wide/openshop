# OpenShop — Deployment & Launch Runbook (v1)

**Status:** Base Sepolia is deployed (10 contracts), the fiat rail (Anchor → attest →
credit) and the UMA dispute path are **both live-verified** (₦→escrow `FUNDED`, and a real
UMA assertion raised → settled → `REFUNDED`). Remaining gates: **Anchor sandbox IP
whitelist** (for the fully-automated funding run), and **auditor + counsel handoff**.

## 1. Deploy to Base Sepolia

**Input needed:** a funded Base Sepolia account (gas) + an RPC URL.

```sh
# 1. fund an account on Base Sepolia (faucet), export its private key
# 2. deploy
PRIVATE_KEY=0x<funded-key> forge script script/Deploy.s.sol:Deploy \
  --rpc-url https://sepolia.base.org --broadcast --verify

# 3. copy the emitted addresses into the web app
#    (web/lib/contracts.ts, or set NEXT_PUBLIC_* env vars)
# 4. point the web app at Sepolia
NEXT_PUBLIC_CHAIN_ID=84532 NEXT_PUBLIC_RPC_URL=https://sepolia.base.org npm run dev
# 5. bootstrap KYC (createAgreement enforces isVerifiedAccount on buyer+seller)
PRIVATE_KEY=0x<verifier> forge script script/Kyc.s.sol:Kyc \
  --rpc-url https://sepolia.base.org --broadcast
```

The `Deploy.s.sol` already wires roles correctly: the `ReceiptMirrorAdapter` becomes the
sole `RECEIPT_MIRROR_ROLE`, the admin revokes its own credit power, and the KYC registry
+ policy adapter are set. The deterministic Anvil addresses in `web/lib/contracts.ts` are
only for local dev — override them with the Sepolia deploy.

Local anvil caveat: a fresh chain has no EntryPoint v0.8 at the canonical address, so
`./scripts/dev.sh` deploys it first (`script/DeployEntryPoint.s.sol`) and passes
`ENTRY_POINT=` to `Deploy.s.sol`. Each anvil restart shifts the deterministic addresses;
`node scripts/sync-local-addresses.mjs` re-syncs web/.env.local, the indexer surfaces map
and mobile/src/contracts.ts from the broadcast (dev.sh runs it automatically).

## 2. Wire live UMA disputes

**Input needed:** USDC on Base + a treasury willing to post the assertion bond.

```solidity
// On the deployed EscrowVault (via a multisig/timelock admin):
vault.setUmaOracle(0x2aBf1Bd76655de80eDB3086114315Eec75AF500c); // UMA OOv3 (Base mainnet)
vault.setDisputeConfig({
  liveness:    24 hours,                                     // challenge window
  identifier:  keccak256("OPENSHOP_DISPUTE"),               // UMA identifier
  bond:        500_000_000,                                 // e.g. $500 in 6-dp USDC (kobo-scale)
  currency:    0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913    // USDC on Base
});
```

Testnet equivalents (for the Sepolia deploy):
- UMA OOv3 (Base Sepolia): `0x0F7fC5E6482f096380db6158f978167b57388deE`
- USDC (Base Sepolia): `0x036CbD53842c5426634e7929541eC2318f3dCF7e`

Then `raiseDispute` mints a real UMA assertion (the treasury posts the bond), and
`assertionResolvedCallback` is the sole resolver — no admin discretion. The `EscrowVault`
must hold the bond currency (USDC) and approve the OOv3 to pull it.

**Live run (2026-12-05):** `script/DisputeDemo.s.sol` posted a real assertion on the Base
Sepolia OOv3 using the default `ASSERT_TRUTH` identifier (custom identifiers need UMA
governance registration), then settled it after the 2-hour liveness window. Result:

- `assertionId`: `0xf5f44989dacbd3fff4963607a0d1373a015619cb9d0d33b6802648f606f30d15`
- `raiseDispute` tx: `0xee77bc746de5ded1f1a78eeda43d1b648e2b9530db2c1bd70a6bb03baee84cfb`
- `getAssertionResult` → `true` (assertion held → buyer wins); agreement `REFUNDED`;
  1 USDC bond returned to the vault. The raise → resolve loop is closed.

## 2b. Off-chain service environment

The web bundle is built with Base Sepolia values (`.env.local`):
`NEXT_PUBLIC_CHAIN_ID=84532`, `NEXT_PUBLIC_RPC_URL=https://sepolia.base.org`, the deployed
`NEXT_PUBLIC_*` contract addresses and same-origin service URLs (`https://buychat.ng`).
Rebuild the web app after any change to `NEXT_PUBLIC_*` values — they are baked in.

| Service | Required env |
|---|---|
| `services/auth/http.mjs` | `AUTH_WEB_URL=https://buychat.ng`; `TERMII_API_KEY` (64-char Termii key), optional `TERMII_SENDER_ID` (default `BuyChat`), `TERMII_SMS_CHANNELS` (default `dnd,generic`). Without `TERMII_API_KEY` SMS is log-only. |
| `services/indexer/run.mjs` | `CHAIN=sepolia`, `RPC_URL=https://base-sepolia-rpc.publicnode.com` (50k range), `INDEXER_LOG_RANGE=50000`, `PORT=3007`. Chunks automatically if the RPC caps the range. |
| `services/notify/run.mjs` | `NOTIFY_PORT=3015` |
| `services/admin/http.mjs` / `services/kyc/http.mjs` | defaults (or `ADMIN_RPC_URL` / `KYC_RPC_URL` to point at Base Sepolia) |
| web (`next start -p 3000`) | built `.next/` with the Base Sepolia `.env.local` |

Single canonical tree: `/opt/openshop` — run every process from there; do not create
duplicate deploy trees. `scripts/prod-up.sh` starts/restarts all six processes from the
checkout with the env files above; nginx also proxies `/api/v1/push-token` to the notify
service (`:3015`) so mobile push-token registration works same-origin.

## 3. Hand off to auditors

The package is ready in `docs/`:

| Doc | Contents |
|---|---|
| `docs/AUDIT.md` | scope (7 contracts), invariants I1–I7, threat model, coverage, open items |
| `docs/THREAT-MODEL.md` | per-contract threat models |
| `docs/SLITHER.md` | Slither run + the 3 fixed findings + false-positive triage |
| `docs/DEPENDENCIES.md` | pinned L0/L1 addresses + verification procedure |

Commission **two** audits (build plan §8):
1. **Custom code** — the 7 `src/` contracts.
2. **Integration with audited bases** — Seaport/UMA/EntryPoint/EAS/OpenZeppelin wiring.

Plus **Nigerian counsel** for: the Anchor partnership contract, CBN 2026 framework, the
Receipt-Mirror-as-claim (not deposit) design, and the EAS attestation.

## 4. Fiat rail on Sepolia (live-verified)

The Anchor → attest → credit loop is wired to the live Sepolia deployment:

- `services/config.mjs` — Sepolia chain/addresses + the 2-of-2 attestor keys
  (`[deployer, keccak256("open-shop-oracle")]`), matching `Deploy.s.sol`.
- `services/attestor/sepolia-live.mjs` — full `provision NUBAN → BookTransfer ₦ →
  detect inbound → attest → credit → FUNDED` against live Sepolia (needs the Anchor API).
- `services/attestor/sepolia-manual.mjs` — the **dashboard/sandbox path**: does only the
  on-chain half (`createAgreement → 2-of-2 attestAndCredit → FUNDED`) with no Anchor API
  calls, so it works regardless of the IP whitelist. Fund the NUBAN via the dashboard
  (Accounts → Simulate Transfer) and run this.

**Live run (2026-12-05):** `sepolia-manual.mjs` completed end-to-end on Base Sepolia —
`status: FUNDED`, `fundedAmount: 10000 kobo` (₦100). `attestAndCredit` tx:
`0x800dccfa…602629`. This closes the "live fiat funding run" gate.

```sh
node services/attestor/sepolia-manual.mjs   # on-chain attest → credit → FUNDED (no API)
```

## Remaining gates (not yet done)

| Gate | Input needed |
|---|---|
| Anchor API live run (full auto: provision+fund+detect) | Anchor sandbox IP whitelist cleared / fixed-IP tunnel |
| Audits + counsel (§3) | engagement |

Live-verified (done): ₦→escrow `FUNDED` (§4), UMA dispute posted → settled → `REFUNDED` (§2).
