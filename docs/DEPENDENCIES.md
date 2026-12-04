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

## To pin (procedure — candidates below are NOT verified until bytecode-checked)

| Need | Candidate | Action |
|---|---|---|
| Smart accounts | eth-infinitism `account-abstraction` **v0.8.0** (installed as `lib/account-abstraction` @ commit `4cbc060`); EntryPoint **v0.8.0** at `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108` (deterministic CREATE2) | `OpenShopAccountFactory` references this EntryPoint (never redeployed). **Bytecode-verify before mainnet:** `cast code 0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108 --rpc-url base` must match the published v0.8 artifact; record the block number |
| Attestations | EAS on Base — `0x4200000000000000000000000000000000000021` (EAS), `0x4200000000000000000000000000000000000020` (SchemaRegistry) — standard OP-stack CREATE2 addresses | confirm via `cast code`; pin the EAS package version |
| Bases | OpenZeppelin (AccessControl, ReentrancyGuard, SafeERC20, TimelockController, ERC-721/1155, UUPS) | pin exact release tag in `foundry.toml` remappings (inherit, never copy) |
| Passkey / WebAuthn | **Daimo `p256-verifier`** (installed as `lib/p256-verifier`; Veridise-audited P256 + WebAuthn); P256 verifier at deterministic CREATE2 `0xc2b78104907F722DABAc4C69f826a522B2754De4` | `OpenShopAccount` verifies WebAuthn assertions via Daimo's `WebAuthn.sol` (never hand-coded). **Bytecode-verify** the P256 verifier before mainnet. NOTE: the vendored pragma was relaxed `0.8.21 → ^0.8.21` (non-logic change) so it compiles at solc 0.8.28. |
| Splits | Seaport `consideration` / OZ PaymentSplitter | no new code |

**Verification command (owner runs once an RPC is configured):**
`cast code <address> --rpc-url base` → non-empty bytecode matching the published artifact;
record the block number here.

**On-chain bytecode check (2026-12-04, block `66,104,509`, `--rpc-url https://mainnet.base.org`):**

| Address | Contract | On-chain bytecode |
|---|---|---|
| `0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108` | EntryPoint v0.8 | ✅ non-empty (43,478 bytes) |
| `0xc2b78104907F722DABAc4C69f826a522B2754De4` | Daimo P256 verifier (CREATE2) | ✅ non-empty (7,076 bytes) |
| `0x9003C82aCD2323366051f3a6fcd3272F0c04b554` | ConditionalTokens 0.8.24 port | ✅ non-empty (31,489 bytes) |

Non-empty bytecode confirms each address is a real deployed contract; the exact byte-for-byte
match against the *published* artifact still requires compiling with the publisher's exact
compiler settings (a deploy-time ritual), since the repo compiles at solc 0.8.28 + via_ir.

## Deferred (re-pin at their phase — NOT Phase 0)

| Need | Note |
|---|---|
| Gnosis Conditional Tokens (Stake) | **Phase-3 gate answered (2026-12-04):** vanilla Gnosis CTF is **NOT** on Base (canonical `0xC59b0e4D…407E0C` → empty bytecode on Base). Two independent `ConditionalTokens` ARE live on Base mainnet: the 0.5.16 original `0x80129e9b…9538` and a 0.8.24 port `0x9003C82a…b554` (audit status unverified). **Decision:** build Stake against the standard `IConditionalTokens` interface with a configurable address; production CTF chosen post-audit. No CTF on Sepolia. |
| CTF AMM (FPMM) | post-v1, only if Stake secondary volume justifies. |
