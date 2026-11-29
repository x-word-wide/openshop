# OpenShop — Deployment & Launch Runbook (v1)

Covers the three remaining gated steps: **deploy to Base Sepolia**, **wire live UMA
disputes**, and **hand off to auditors**. Each is a short command/set once the one
external input per step exists.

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
```

The `Deploy.s.sol` already wires roles correctly: the `ReceiptMirrorAdapter` becomes the
sole `RECEIPT_MIRROR_ROLE`, the admin revokes its own credit power, and the KYC registry
+ policy adapter are set. The deterministic Anvil addresses in `web/lib/contracts.ts` are
only for local dev — override them with the Sepolia deploy.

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

## The one remaining unknown

The Anchor API key still returns `403 Forbidden` (account-level, being handled with Anchor).
Once that clears, the live funding loop is one command:

```sh
node services/attestor/watch-demo.mjs   # real detectInbound → attest → credit
```
