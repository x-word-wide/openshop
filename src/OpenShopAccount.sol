// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SimpleAccount} from "account-abstraction/accounts/SimpleAccount.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {SIG_VALIDATION_FAILED, SIG_VALIDATION_SUCCESS} from "account-abstraction/core/Helpers.sol";
import {WebAuthn} from "p256-verifier/src/WebAuthn.sol";
import {IPolicyAdapter} from "./interfaces/IPolicyAdapter.sol";

/// @notice OpenShop ERC-4337 Smart Account (build plan §4.1, §4.28).
///
/// Inherits eth-infinitism's audited `SimpleAccount` (we never hand-code signature
/// validation) and adds the two things the plan asks for on top of the audited base:
///
///  1. Session keys — a UserOp may be authorised by a session key instead of the owner.
///     The key's caps / expiry / revoke / allowed-contract list are enforced by the
///     `PolicyAdapter` (the gate, §4.9/§4.17); this account only checks that the key is
///     bound to it and that the call target is on the key's allow-list. Kobo spend caps
///     are enforced downstream by the target contract (EscrowVault / FoodBarnVault).
///
///  2. Recovery — `initiateRecovery(newSigner)` starts a 24–48h timelock, freezes every
///     session key (permanent burn), pauses in-flight approvals, and bumps a recovery
///     epoch. `finalizeRecovery()` rotates the owner signer; `cancelRecovery()` unwinds.
///     Optional guardians (≤3) can also initiate/cancel, for the lost-device case.
///
///  3. Passkey signer — the account can be owned by a WebAuthn passkey (a P-256 public
///     key). WebAuthn assertions are verified with Daimo's audited `WebAuthn` library
///     (Veridise-audited P256 + WebAuthn), never hand-coded (build plan §3).
contract OpenShopAccount is SimpleAccount {
    using ECDSA for bytes32;

    uint256 public constant MIN_RECOVERY_TIMELOCK = 24 hours;
    uint256 public constant MAX_RECOVERY_TIMELOCK = 48 hours;
    uint256 public constant MAX_GUARDIANS = 3;

    IPolicyAdapter public policy;
    uint256 public recoveryTimelock;

    // Recovery state.
    address public pendingSigner;
    uint256 public recoveryInitiatedAt;
    uint256 public recoveryEpoch; // bumped on every initiation (§4.1 "bump revoke nonce")
    bool public paused; // blocks approvals during the recovery window (§4.1)

    // Optional guardians (≤3) that may initiate/cancel recovery.
    address[] public guardians;
    mapping(address => bool) public isGuardian;

    // Passkey signer (WebAuthn, §4.1): the P-256 public key that owns the account.
    // (0,0) = no passkey set (fall back to the ECDSA owner).
    uint256 public passkeyX;
    uint256 public passkeyY;

    struct PasskeySignature {
        bytes authenticatorData;
        string clientDataJSON;
        uint256 challengeLocation;
        uint256 responseTypeLocation;
        uint256 r;
        uint256 s;
    }

    event OpenShopAccountInitialized(IEntryPoint indexed entryPoint, address indexed owner, IPolicyAdapter policy, uint256 recoveryTimelock);
    event RecoveryInitiated(address indexed pendingSigner, uint256 initiatedAt, uint256 finalizeAt, uint256 epoch);
    event RecoveryFinalized(address indexed newSigner);
    event RecoveryCancelled();
    event GuardiansSet(address[] guardians);

    error ZeroAddress();
    error NotAuthorized();
    error NoPendingRecovery();
    error TimelockNotElapsed();
    error BadTimelock();
    error TooManyGuardians();

    constructor(IEntryPoint anEntryPoint) SimpleAccount(anEntryPoint) {}

    /// @dev Full initializer — owner, policy gate, and recovery timelock.
    function initializeAccount(address anOwner, address policy_, uint256 recoveryTimelock_) public virtual initializer {
        _initialize(anOwner, policy_, recoveryTimelock_);
    }

    /// @dev Block the inherited single-arg initializer: it would leave the account
    /// without a policy gate or recovery timelock.
    function initialize(address) public virtual override {
        revert("use full initializer");
    }

    function _initialize(address anOwner, address policy_, uint256 recoveryTimelock_) internal virtual {
        super._initialize(anOwner);
        if (policy_ == address(0)) revert ZeroAddress();
        if (recoveryTimelock_ < MIN_RECOVERY_TIMELOCK || recoveryTimelock_ > MAX_RECOVERY_TIMELOCK) revert BadTimelock();
        policy = IPolicyAdapter(policy_);
        recoveryTimelock = recoveryTimelock_;
        emit OpenShopAccountInitialized(entryPoint(), anOwner, policy, recoveryTimelock_);
    }

    // ------------------------------------------------------------------ recovery (§4.1)

    modifier recoveryAuthorized() {
        if (msg.sender != owner && !isGuardian[msg.sender]) revert NotAuthorized();
        _;
    }

    function initiateRecovery(address newSigner) external recoveryAuthorized {
        if (newSigner == address(0)) revert ZeroAddress();
        pendingSigner = newSigner;
        recoveryInitiatedAt = block.timestamp;
        recoveryEpoch += 1;

        // Freeze all session keys (permanent burn) + pause in-flight approvals.
        paused = true;
        policy.freezePrincipal(address(this));

        emit RecoveryInitiated(newSigner, recoveryInitiatedAt, recoveryInitiatedAt + recoveryTimelock, recoveryEpoch);
    }

    function cancelRecovery() external recoveryAuthorized {
        if (pendingSigner == address(0)) revert NoPendingRecovery();
        _clearRecovery();
        paused = false; // resume approvals; session keys stay burned (safe default)
        emit RecoveryCancelled();
    }

    function finalizeRecovery() external {
        if (pendingSigner == address(0)) revert NoPendingRecovery();
        if (block.timestamp < recoveryInitiatedAt + recoveryTimelock) revert TimelockNotElapsed();
        address newSigner = pendingSigner;
        _clearRecovery();
        owner = newSigner; // rotate the signer — queued ops by the old key become invalid
        paused = false;
        emit RecoveryFinalized(newSigner);
    }

    function _clearRecovery() internal {
        pendingSigner = address(0);
        recoveryInitiatedAt = 0;
    }

    // ------------------------------------------------------------------- guardians

    function setGuardians(address[] calldata newGuardians) external onlyOwner {
        if (newGuardians.length > MAX_GUARDIANS) revert TooManyGuardians();
        uint256 len = guardians.length;
        for (uint256 i = 0; i < len; i++) {
            isGuardian[guardians[i]] = false;
        }
        for (uint256 i = 0; i < newGuardians.length; i++) {
            if (newGuardians[i] == address(0) || newGuardians[i] == owner) revert ZeroAddress();
            isGuardian[newGuardians[i]] = true;
        }
        guardians = newGuardians;
        emit GuardiansSet(newGuardians);
    }

    // --------------------------------------------------------------- passkey (WebAuthn)

    /// @dev Set the P-256 passkey that owns the account (owner-only). Clearing sets (0,0)
    /// and falls back to the ECDSA owner.
    function setPasskey(uint256 x, uint256 y) external onlyOwner {
        passkeyX = x;
        passkeyY = y;
    }

    function clearPasskey() external onlyOwner {
        passkeyX = 0;
        passkeyY = 0;
    }

    // -------------------------------------------------------------- session keys

    /// @dev A session-key signature is 85 bytes: 65-byte ECDSA sig by the session key,
    /// followed by the 20-byte session-key address. An owner signature stays 65 bytes.
    function _validateSignature(PackedUserOperation calldata userOp, bytes32 userOpHash)
        internal
        view
        override
        returns (uint256 validationData)
    {
        if (paused) return SIG_VALIDATION_FAILED;

        bytes calldata sig = userOp.signature;
        if (sig.length == 85) {
            address sessionKey = address(bytes20(sig[65:85]));
            if (sessionKey != ECDSA.recover(userOpHash, bytes(sig[0:65]))) return SIG_VALIDATION_FAILED;
            if (policy.principalOf(sessionKey) != address(this)) return SIG_VALIDATION_FAILED;
            if (!_sessionKeyTargetsAllowed(sessionKey, userOp.callData)) return SIG_VALIDATION_FAILED;
            return SIG_VALIDATION_SUCCESS;
        }

        // Passkey (WebAuthn) signature: a 0x01 prefix + the encoded PasskeySignature.
        if (sig.length > 0 && sig[0] == 0x01) {
            if (passkeyX == 0 && passkeyY == 0) return SIG_VALIDATION_FAILED; // no passkey set
            PasskeySignature memory ps = abi.decode(sig[1:], (PasskeySignature));
            if (
                !WebAuthn.verifySignature(
                    abi.encodePacked(userOpHash),
                    ps.authenticatorData,
                    true, // require user verification
                    ps.clientDataJSON,
                    ps.challengeLocation,
                    ps.responseTypeLocation,
                    ps.r,
                    ps.s,
                    passkeyX,
                    passkeyY
                )
            ) return SIG_VALIDATION_FAILED;
            return SIG_VALIDATION_SUCCESS;
        }

        if (owner != ECDSA.recover(userOpHash, bytes(sig))) return SIG_VALIDATION_FAILED;
        return SIG_VALIDATION_SUCCESS;
    }

    /// @dev Every target in the UserOp callData must be on the session key's allow-list.
    /// Caps (kobo) are enforced downstream by the target contract, not here.
    function _sessionKeyTargetsAllowed(address sessionKey, bytes calldata callData) internal view returns (bool) {
        if (callData.length < 4) return false;
        bytes4 selector = bytes4(callData[0:4]);

        if (selector == this.execute.selector) {
            (address target,) = abi.decode(callData[4:], (address, uint256));
            return policy.assertAllowed(sessionKey, target, 0);
        }
        if (selector == this.executeBatch.selector) {
            Call[] memory calls = abi.decode(callData[4:], (Call[]));
            for (uint256 i = 0; i < calls.length; i++) {
                if (!policy.assertAllowed(sessionKey, calls[i].target, 0)) return false;
            }
            return true;
        }
        return false;
    }

    // ------------------------------------------------------- pause gate on execution

    /// @dev Blocks direct `execute`/`executeBatch` during the recovery window. Recovery
    /// finalise/cancel are separate external entry points and are intentionally not gated.
    function _requireForExecute() internal view override {
        if (paused) revert("paused");
        super._requireForExecute();
    }
}
