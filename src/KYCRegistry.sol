// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {IKYCRegistry} from "./interfaces/IKYCRegistry.sol";

/// @notice OpenShop KYC passport — privacy-preserving on-chain identity (build plan §4.3).
/// Only `tier`, `countryCode` and a `nullifier` are stored on-chain. No BVN/NIN or
/// documents. The ZK verifier writes the record and links it to a smart account;
/// consumers read tier/country or check `isVerifiedAccount`.
contract KYCRegistry is IKYCRegistry, AccessControl {
    bytes32 public constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");

    struct KycRecord {
        uint8 tier;
        bytes2 countryCode; // ISO 3166-1 alpha-2 ("NG")
        bool verified;
    }

    mapping(bytes32 => KycRecord) public records; // nullifier -> record
    mapping(address => bytes32) public accountNullifier; // smart account -> nullifier

    event KycSet(bytes32 indexed nullifier, uint8 tier, bytes2 countryCode);
    event AccountLinked(address indexed account, bytes32 indexed nullifier);

    constructor(address verifier) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(VERIFIER_ROLE, verifier);
    }

    function setKyc(bytes32 nullifier, uint8 tier, bytes2 countryCode)
        external
        onlyRole(VERIFIER_ROLE)
    {
        require(nullifier != bytes32(0), "zero nullifier");
        require(tier > 0, "zero tier");
        require(countryCode != bytes2(0), "zero country");
        records[nullifier] = KycRecord(tier, countryCode, true);
        emit KycSet(nullifier, tier, countryCode);
    }

    /// @dev links a smart account to an already-verified nullifier (one link per account).
    function linkAccount(address account, bytes32 nullifier) external onlyRole(VERIFIER_ROLE) {
        require(account != address(0), "zero account");
        require(records[nullifier].verified, "nullifier not verified");
        require(accountNullifier[account] == bytes32(0), "already linked");
        accountNullifier[account] = nullifier;
        emit AccountLinked(account, nullifier);
    }

    function isVerified(bytes32 nullifier) external view returns (bool) {
        return records[nullifier].verified;
    }

    function isVerifiedAccount(address account) external view returns (bool) {
        bytes32 n = accountNullifier[account];
        return n != bytes32(0) && records[n].verified;
    }

    function tierOf(bytes32 nullifier) external view returns (uint8) {
        return records[nullifier].tier;
    }

    function countryOf(bytes32 nullifier) external view returns (bytes2) {
        return records[nullifier].countryCode;
    }
}
