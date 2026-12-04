// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Surface the EscrowVault + OpenShopAccount need from the agent policy gate
/// (build plan §4.9, §4.1, §4.17).
interface IPolicyAdapter {
    function principalOf(address key) external view returns (address);

    /// @dev `target` is checked against the key's `allowedContracts` (if non-empty) and
    /// the key must not belong to a frozen principal (recovery freeze, §4.1).
    function assertAllowed(address key, address target, uint256 amountKobo) external view returns (bool);

    function recordSpend(address key, uint256 amountKobo) external;

    /// @notice Pin the list of contracts a session key may call. Empty = unrestricted.
    function setAllowedContracts(address key, address[] calldata contracts) external;

    /// @notice Freeze every session key of a principal (recovery initiation, §4.1).
    function freezePrincipal(address principal) external;

    function principalFrozen(address principal) external view returns (bool);
}
