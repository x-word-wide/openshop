// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {IPolicyAdapter} from "./interfaces/IPolicyAdapter.sol";

/// @notice OpenShop agent policy gate (build plan §4.9, §4.32 item 8).
/// The on-chain enforcement point for agent session keys: caps (per-tx + daily), expiry,
/// an allow-list of target contracts, principal binding, a kill switch, and a recovery
/// freeze (build plan §4.1). The SDK `permission.assert` is a UX mirror — this contract
/// is the gate. Holds/moves no funds.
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
        address[] allowedContracts; // empty = unrestricted (build plan §4.1)
    }

    mapping(address => SessionKey) public keys;
    mapping(address => bool) public frozenPrincipals; // recovery freeze (§4.1)

    event KeyGranted(address indexed key, address indexed principal, uint256 capPerTx, uint256 capDaily, uint256 expiresAt);
    event KeyRevoked(address indexed key);
    event AllowedContractsSet(address indexed key);
    event PrincipalFrozen(address indexed principal);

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
        delete keys[key].allowedContracts; // re-grant resets the allow-list
        keys[key].principal = principal;
        keys[key].capPerTx = capPerTx;
        keys[key].capDaily = capDaily;
        keys[key].dailySpent = 0;
        keys[key].lastSpendDay = block.timestamp / 1 days;
        keys[key].expiresAt = expiresAt;
        keys[key].revoked = false;
        emit KeyGranted(key, principal, capPerTx, capDaily, expiresAt);
    }

    function setAllowedContracts(address key, address[] calldata contracts) external onlyRole(GRANTER_ROLE) {
        SessionKey storage k = keys[key];
        require(k.principal != address(0), "no key");
        delete k.allowedContracts;
        for (uint256 i = 0; i < contracts.length; i++) {
            k.allowedContracts.push(contracts[i]);
        }
        emit AllowedContractsSet(key);
    }

    function revoke(address key) external {
        SessionKey storage k = keys[key];
        require(k.principal != address(0), "no key");
        require(msg.sender == k.principal || hasRole(GRANTER_ROLE, msg.sender), "not authorized");
        k.revoked = true;
        emit KeyRevoked(key);
    }

    /// @dev Callable by the principal itself (self-freeze on recovery) or a granter.
    function freezePrincipal(address principal) external {
        require(principal != address(0), "zero");
        require(msg.sender == principal || hasRole(GRANTER_ROLE, msg.sender), "not authorized");
        frozenPrincipals[principal] = true;
        emit PrincipalFrozen(principal);
    }

    function principalFrozen(address principal) external view returns (bool) {
        return frozenPrincipals[principal];
    }

    function principalOf(address key) external view returns (address) {
        return keys[key].principal;
    }

    /// @dev pure check — the consuming contract calls this before authorising, then
    /// calls `recordSpend` after the action commits.
    function assertAllowed(address key, address target, uint256 amountKobo) external view returns (bool) {
        SessionKey storage k = keys[key];
        if (k.principal == address(0) || k.revoked) return false;
        if (frozenPrincipals[k.principal]) return false; // recovery freeze (§4.1)
        if (block.timestamp > k.expiresAt) return false;
        if (amountKobo > k.capPerTx) return false;
        uint256 dayIndex = block.timestamp / 1 days;
        uint256 spent = (dayIndex == k.lastSpendDay) ? k.dailySpent : 0;
        if (amountKobo + spent > k.capDaily) return false;
        if (k.allowedContracts.length > 0 && !_contains(k.allowedContracts, target)) return false;
        return true;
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

    function _contains(address[] storage arr, address a) internal view returns (bool) {
        for (uint256 i = 0; i < arr.length; i++) {
            if (arr[i] == a) return true;
        }
        return false;
    }
}
