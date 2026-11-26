// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal UMA Optimistic Oracle v3 surface used by EscrowVault (build plan §3/§4.7).
/// Base mainnet OOv3: `0x2aBf1Bd76655de80eDB3086114315Eec75AF500c`.
///
/// Dispute resolution flow: EscrowVault.raiseDispute asserts a claim ("buyer should win
/// the dispute for agreement X") via `assertTruth`, then the OOv3 calls
/// `assertionResolvedCallback(assertionId, assertedTruthfully)` back on EscrowVault after
/// the liveness/challenge period (v1 arbiter = UMA DVM). No admin discretionary resolution.
interface IOptimisticOracleV3 {
    /// @notice Asserts a truth claim and posts a bond; returns the assertion id.
    function assertTruth(
        bytes memory claim,
        address asserter,
        address callbackRecipient,
        address escalationManager,
        uint64 liveness,
        address currency,
        uint256 bond,
        bytes32 identifier,
        bytes32 domainId
    ) external returns (bytes32 assertionId);

    /// @notice Called by the OOv3 on the asserter after the assertion is resolved.
    function assertionResolvedCallback(bytes32 assertionId, bool assertedTruthfully) external;
}
