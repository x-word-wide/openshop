// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {IEAS} from "./interfaces/IEAS.sol";

/// @notice OpenShop Country EAS Badge (build plan §4.8 — one of the three localised
/// pieces: Country EAS Badge, a licensed rail adapter, jurisdiction-matched jurors).
/// The verifier attests an EAS badge carrying the account's `countryCode`; consumers read
/// the badge to enable a jurisdiction's local rail. The attestation is a portable EAS
/// record (not OpenShop storage) — this contract holds/moves no funds.
contract CountryBadge is AccessControl {
    bytes32 public constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");

    IEAS public immutable eas;
    bytes32 public immutable schemaUid;

    mapping(address => bytes2) public badgeCountry; // account -> countryCode (from the badge)
    mapping(address => bytes32) public badgeUid; // account -> attestation uid

    event BadgeAttested(address indexed account, bytes2 countryCode, bytes32 uid);

    constructor(IEAS eas_, bytes32 schemaUid_) {
        require(address(eas_) != address(0) && schemaUid_ != bytes32(0), "zero");
        eas = eas_;
        schemaUid = schemaUid_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /// @dev The verifier attests a country badge for an already-KYC-verified account.
    function attest(address account, bytes2 countryCode) external onlyRole(VERIFIER_ROLE) returns (bytes32 uid) {
        require(account != address(0), "zero account");
        require(countryCode != bytes2(0), "zero country");

        IEAS.AttestationRequest memory req = IEAS.AttestationRequest({
            schema: schemaUid,
            data: IEAS.AttestationRequestData({
                recipient: account,
                expirationTime: 0, // no expiry
                revocable: true,
                refUID: bytes32(0),
                data: abi.encode(countryCode),
                value: 0
            })
        });
        uid = eas.attest(req);
        badgeUid[account] = uid;
        badgeCountry[account] = countryCode;
        emit BadgeAttested(account, countryCode, uid);
    }

    function hasBadge(address account, bytes2 countryCode) external view returns (bool) {
        return badgeCountry[account] == countryCode;
    }
}
