// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal surface the EscrowVault needs from the agent policy gate (build plan §4.9).
interface IPolicyAdapter {
    function principalOf(address key) external view returns (address);

    function assertAllowed(address key, address target, uint256 amountKobo) external view returns (bool);

    function recordSpend(address key, uint256 amountKobo) external;
}
