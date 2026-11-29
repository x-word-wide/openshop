# OpenShop — Slither scan (v1)

Run: `docker run --rm -v "$PWD":/src -w /src trailofbits/eth-security-toolbox slither src/ --filter-paths 'test|script|lib'`

Result: **36 contracts, 23 findings — all false-positive/benign/by-design after the 3 fixes below.**

## Fixed (real findings)

| Finding | Fix |
|---|---|
| `reentrancy-no-eth` — `EscrowVault.approveMilestone` called `PolicyAdapter.recordSpend` (external) *before* `_releaseMilestone` wrote state | Moved `recordSpend` after `_releaseMilestone` (CEI ordering). Also `nonReentrant`-guarded. |
| `missing-zero-check` — `setPolicyAdapter` / `setKycRegistry` accepted `address(0)` | Added `require(addr != address(0))` (matches `setUmaOracle`). |
| `cache-array-length` — `ReceiptMirrorAdapter._activeAttestorCount` loop read `.length` each iteration | Cached the length. |

## Remaining (false positives / by design)

| Finding | Why it's safe |
|---|---|
| `uninitialized-state` — `disputeBond`, `disputeCurrency` | Intentionally `0` in v1 (§4.32): the treasury posts the UMA bond only at live launch. |
| `incorrect-equality` — `dayIndex == lastSpendDay` in `PolicyAdapter` | Correct daily-spend reset; `dayIndex` is `block.timestamp / 1 days`, not attacker-controlled. |
| `uninitialized-local` — `totalMilestone` | `uint256` defaults to `0`, then accumulated. |
| `reentrancy-benign` — `raiseDispute` → `assertTruth` | `nonReentrant`-guarded; classified "benign" by Slither. |
| `timestamp` — `require(status == …)`, `block.timestamp` windows | Status `require`s are state, not time; the time windows (`autoReleaseAt`, `expiry`, `expiresAt`) are legitimate. |
| `constable-states` — `disputeBond`, `disputeLiveness`, `requiredSignatures`, etc. | Deliberately **configurable** (timelocked config), not constants. |

## Status

No exploitable findings. The 3 real issues are fixed; 60 Foundry tests still green after the fixes.
