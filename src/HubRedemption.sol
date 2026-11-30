// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice FoodBarn hub redemption (build plan §4.15, FB2). At dispatch the dispatcher
/// commits a QR token hash + a salted PIN commitment (`keccak256(PIN, hubSecret, nonce)`).
/// The hub operator scans the QR and enters the 6-digit PIN to redeem. The PIN is never
/// stored plaintext; a bare 6-digit hash would be offline-brute-forceable, so the salt
/// (hubSecret) + nonce raise the cost. Redemption is valid only once on-chain state
/// changes — no offline credit. Locks after 3 failed attempts.
contract HubRedemption is AccessControl, ReentrancyGuard {
    bytes32 public constant HUB_ROLE = keccak256("HUB_ROLE");
    bytes32 public constant DISPATCHER_ROLE = keccak256("DISPATCHER_ROLE");

    uint8 public constant MAX_ATTEMPTS = 3;

    bytes32 private hubSecret;

    struct Redemption {
        bytes32 pinCommit; // keccak256(PIN, hubSecret, nonce)
        uint256 nonce;
        uint256 expiry;
        uint8 attempts;
        bool redeemed;
    }

    mapping(bytes32 => Redemption) public redemptions; // qrHash -> redemption

    event RedemptionCommitted(bytes32 indexed qrHash, uint256 expiry);
    event RedemptionRedeemed(bytes32 indexed qrHash);
    event RedemptionLocked(bytes32 indexed qrHash);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(HUB_ROLE, admin);
        _grantRole(DISPATCHER_ROLE, admin);
    }

    /// @dev shared secret with the hub operator; the PIN commitment is salted with it.
    function setHubSecret(bytes32 secret) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(secret != bytes32(0), "zero secret");
        hubSecret = secret;
    }

    /// @dev dispatcher/backend commits the (qrHash, pinCommit) at dispatch time.
    function commitRedemption(bytes32 qrHash, bytes32 pinCommit, uint256 nonce, uint256 expiry)
        external
        onlyRole(DISPATCHER_ROLE)
    {
        require(qrHash != bytes32(0), "zero qr");
        require(pinCommit != bytes32(0), "zero commit");
        require(redemptions[qrHash].pinCommit == bytes32(0), "exists");
        require(expiry > block.timestamp, "expired");
        redemptions[qrHash] = Redemption(pinCommit, nonce, expiry, 0, false);
        emit RedemptionCommitted(qrHash, expiry);
    }

    /// @dev hub operator scans the QR and enters the PIN.
    function redeem(bytes32 qrHash, uint256 pin) external onlyRole(HUB_ROLE) nonReentrant {
        Redemption storage r = redemptions[qrHash];
        require(r.pinCommit != bytes32(0), "unknown");
        require(!r.redeemed, "already redeemed");
        require(block.timestamp <= r.expiry, "expired");
        require(r.attempts < MAX_ATTEMPTS, "locked");

        if (keccak256(abi.encodePacked(pin, hubSecret, r.nonce)) == r.pinCommit) {
            r.redeemed = true;
            emit RedemptionRedeemed(qrHash);
        } else {
            r.attempts += 1;
            if (r.attempts >= MAX_ATTEMPTS) emit RedemptionLocked(qrHash);
        }
    }

    function isRedeemed(bytes32 qrHash) external view returns (bool) {
        return redemptions[qrHash].redeemed;
    }

    function attemptsOf(bytes32 qrHash) external view returns (uint8) {
        return redemptions[qrHash].attempts;
    }
}
