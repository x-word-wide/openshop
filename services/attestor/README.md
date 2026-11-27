# OpenShop — Attestor (off-chain fiat bridge)

The off-chain glue that completes the fiat bridge: it signs the EIP-712 `FundsHeld`
attestation with 2-of-N attestor keys and calls `ReceiptMirrorAdapter.attestAndCredit`,
which credits the escrow. This mirrors the plan's `RailAdapter.signFundsHeld` + the
"re-query Anchor, never trust the webhook" rule.

## Files

- `attestor.mjs` — `fundsHeldDigest` (EIP-712), `signFundsHeld`, `attestAndCredit`.
- `demo.mjs` — deploys EscrowVault + ReceiptMirrorAdapter on Anvil, creates an agreement,
  runs the attestor, and verifies the escrow reaches FUNDED.

## Verified (2026-11-27, against local Anvil)

```
digest match: YES ✓            (off-chain hashTypedData == contract's fundsHeldDigest)
attestAndCredit tx: broadcast  (2 attestor EIP-712 signatures verified on-chain)
escrow status: 1 (FUNDED ✓)
```

## Run

```sh
anvil                        # local chain
node services/attestor/demo.mjs
```

## Next (production gap)

The `detectInbound` step — watching an Anchor NUBAN for a cleared credit and then
attesting — still needs a funding source or webhook. The signing + on-chain credit path
(proven above) is exactly what fires once an inbound is confirmed; the Anchor polling
client (`services/anchor/anchor-client.mjs` → `listTransactions`) is ready for it.
