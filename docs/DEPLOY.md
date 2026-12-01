# OpenShop — Deployment & Launch Runbook (v1)

**Status:** Base Sepolia is deployed (10 contracts), the fiat rail (Anchor → attest →
credit) is code-complete and its 2-of-2 attestor keys are verified against the live
mirror. Remaining gates: **live UMA disputes** (treasury USDC), **Anchor sandbox IP
whitelist** (for the live funding run), and **auditor + counsel handoff**.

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

## 4. Fiat rail on Sepolia (code-complete)

The Anchor → attest → credit loop is wired to the live Sepolia deployment:

- `services/config.mjs` — Sepolia chain/addresses + the 2-of-2 attestor keys
  (`[deployer, keccak256("open-shop-oracle")]`), matching `Deploy.s.sol`.
- `services/attestor/sepolia-live.mjs` — full `provision NUBAN → BookTransfer ₦ →
  detect inbound → attest → credit → FUNDED` against live Sepolia.

Run it with:

```sh
node services/attestor/sepolia-live.mjs
```

**One external blocker remains:** the Anchor sandbox key (`K0nP8`) is IP-whitelisted and
the dev machine's IP rotates (mobile/carrier). For the live run, either clear the sandbox
key's IP whitelist (recommended — sandbox has no real funds) or develop through a
fixed-IP VPN.

## Remaining gates (not yet done)

| Gate | Input needed |
|---|---|
| Live UMA disputes (§2) | treasury USDC on Base |
| Live fiat funding run | Anchor sandbox IP whitelist cleared |
| Audits + counsel (§3) | engagement |

The one command once Anchor is open:

```sh
node services/attestor/sepolia-live.mjs   # real detectInbound → attest → credit on Sepolia
```
