// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {IPolicyAdapter} from "./interfaces/IPolicyAdapter.sol";

/// @notice OpenShop agent policy gate (build plan §4.9, §4.32 item 8).
/// The on-chain enforcement point for agent session keys: caps (per-tx + daily), expiry,
/// principal binding, and a kill switch. The SDK `permission.assert` is a UX mirror —
/// this contract is the gate. Holds/moves no funds.
contract PolicyAdapter is IPolicyAdapter, AccessControl {
    bytes32 public constant GRANTER_ROLE = keccak256("GRANTER_ROLE");

    struct SessionKey {
        address principal;
        uint256 capPerTx;
        uint256 capDaily;
        uint256 dailySpent;
        uint256 lastSpendDay; // day index (block.timestamp / 1 days)
        uint256 expiresAt;
        bool revoked;
    }

    mapping(address => SessionKey) public keys;

    event KeyGranted(address indexed key, address indexed principal, uint256 capPerTx, uint256 capDaily, uint256 expiresAt);
    event KeyRevoked(address indexed key);

    constructor(address granter) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(GRANTER_ROLE, granter);
    }

    function grant(
        address key,
        address principal,
        uint256 capPerTx,
        uint256 capDaily,
        uint256 expiresAt
    ) external onlyRole(GRANTER_ROLE) {
        require(key != address(0) && principal != address(0), "zero");
        require(expiresAt > block.timestamp, "already expired");
        require(capPerTx <= capDaily, "perTx > daily");
        keys[key] = SessionKey(principal, capPerTx, capDaily, 0, block.timestamp / 1 days, expiresAt, false);
        emit KeyGranted(key, principal, capPerTx, capDaily, expiresAt);
    }

    function revoke(address key) external {
        SessionKey storage k = keys[key];
        require(k.principal != address(0), "no key");
        require(msg.sender == k.principal || hasRole(GRANTER_ROLE, msg.sender), "not authorized");
        k.revoked = true;
        emit KeyRevoked(key);
    }

    function principalOf(address key) external view returns (address) {
        return keys[key].principal;
    }

    /// @dev pure check — the consuming contract calls this before authorising, then
    /// calls `recordSpend` after the action commits.
    function assertAllowed(address key, address, uint256 amountKobo) external view returns (bool) {
        SessionKey storage k = keys[key];
        if (k.principal == address(0) || k.revoked) return false;
        if (block.timestamp > k.expiresAt) return false;
        if (amountKobo > k.capPerTx) return false;
        uint256 dayIndex = block.timestamp / 1 days;
        uint256 spent = (dayIndex == k.lastSpendDay) ? k.dailySpent : 0;
        return amountKobo + spent <= k.capDaily;
    }

    function recordSpend(address key, uint256 amountKobo) external {
        SessionKey storage k = keys[key];
        require(k.principal != address(0), "no key");
        uint256 dayIndex = block.timestamp / 1 days;
        if (dayIndex != k.lastSpendDay) {
            k.lastSpendDay = dayIndex;
            k.dailySpent = amountKobo;
        } else {
            k.dailySpent += amountKobo;
        }
    }
}
