// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";

/// @notice OpenShop KYC passport — privacy-preserving on-chain identity (build plan §4.3).
/// Only `tier`, `countryCode` and a `nullifier` are stored on-chain. No BVN/NIN or
/// documents. The ZK verifier writes the record; consumers read tier/country only.
contract KYCRegistry is AccessControl {
    bytes32 public constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");

    struct KycRecord {
        uint8 tier;
        bytes2 countryCode; // ISO 3166-1 alpha-2 ("NG")
        bool verified;
    }

    mapping(bytes32 => KycRecord) public records; // nullifier -> record

    event KycSet(bytes32 indexed nullifier, uint8 tier, bytes2 countryCode);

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

    function isVerified(bytes32 nullifier) external view returns (bool) {
        return records[nullifier].verified;
    }

    function tierOf(bytes32 nullifier) external view returns (uint8) {
        return records[nullifier].tier;
    }

    function countryOf(bytes32 nullifier) external view returns (bytes2) {
        return records[nullifier].countryCode;
    }
}
