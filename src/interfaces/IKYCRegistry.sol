// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal surface the EscrowVault needs from the KYC registry (build plan §4.3).
interface IKYCRegistry {
    function isVerifiedAccount(address account) external view returns (bool);

    function accountNullifier(address account) external view returns (bytes32);
}
