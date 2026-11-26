# OpenShop — Dependency Pin (Phase 0)

Pin exact versions/addresses for every L0/L1 dependency. **Evidence rule:** an address is
"pinned" only when its deployed bytecode has been checked against the published artifact
(`cast code <addr> --rpc-url base`) and the block number is recorded here. No
"well-known address" claims.

## Verified addresses

| Need | Contract | Chain | Address | Source |
|---|---|---|---|---|
| Marketplace / atomic orders | Seaport 1.6 | Base mainnet | `0x0000000000000068F116a894984e2DB1123eB395` | build plan §3 |
| Dispute / oracle | UMA OptimisticOracleV3 | Base mainnet (8453) | `0x2aBf1Bd76655de80eDB3086114315Eec75AF500c` | UMA `packages/core/networks/8453.json` |
| UMA registry | Finder | Base mainnet | `0x7E6d9618Ba8a87421609352d6e711958A97e2512` | same |
| Dispute / oracle (test) | UMA OptimisticOracleV3 | Base Sepolia (84532) | `0x0F7fC5E6482f096380db6158f978167b57388deE` | UMA `packages/core/networks/84532.json` |

## To pin (procedure)

| Need | Candidate | Action |
|---|---|---|
| Smart accounts | eth-infinitism EntryPoint **v0.8** | pin release commit + address; verify bytecode on Base |
| Attestations | EAS on Base (`0x4200…0021` EAS / `0x4200…0020` SchemaRegistry — standard OP-stack addresses) | confirm via `cast code`; pin package version |
| Bases | OpenZeppelin (AccessControl, ReentrancyGuard, SafeERC20, TimelockController, ERC-721/1155, UUPS) | pin exact release in `foundry.toml` remappings; inherit |
| Passkey / recovery | audited ERC-4337 passkey + social-recovery module (Safe or vetted) | select one; record audit link |
| Splits | Seaport `consideration` / OZ PaymentSplitter | no new code |

## Deferred (re-pin at their phase — NOT Phase 0)

| Need | Note |
|---|---|
| Gnosis Conditional Tokens (Stake) | **Verify CTF is actually deployed on Base before Phase 3.** Polymarket runs a CTF *fork* on Polygon, not vanilla Gnosis CTF on Base. If absent, choose an audited conditional-token contract already live on Base — do **not** self-deploy a fork (L0 rule). Phase 3 gate / owner decision. |
| CTF AMM (FPMM) | post-v1, only if Stake secondary volume justifies. |
