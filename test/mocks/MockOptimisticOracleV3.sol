// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IOptimisticOracleV3} from "../../src/interfaces/IOptimisticOracleV3.sol";

/// @notice Minimal UMA OOv3 mock for testing the assertion flow. `assertTruth` returns a
/// deterministic assertionId; `settle` simulates the OOv3 resolving and calling
/// `assertionResolvedCallback` back on the asserter (EscrowVault or StakeMarketFactory).
contract MockOptimisticOracleV3 {
    uint256 private _nonce;

    event AssertionCreated(bytes32 indexed assertionId, bytes claim);

    function assertTruth(
        bytes memory claim,
        address asserter,
        address,
        address,
        uint64,
        address,
        uint256,
        bytes32,
        bytes32
    ) external returns (bytes32 assertionId) {
        assertionId = keccak256(abi.encode(++_nonce, asserter, claim));
        emit AssertionCreated(assertionId, claim);
    }

    /// @dev simulate the OOv3 resolving: call the asserter's assertionResolvedCallback.
    function settle(address asserter, bytes32 assertionId, bool assertedTruthfully) external {
        IOptimisticOracleV3(asserter).assertionResolvedCallback(assertionId, assertedTruthfully);
    }
}
