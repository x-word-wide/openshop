// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "openzeppelin-contracts/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "openzeppelin-contracts/contracts/utils/cryptography/EIP712.sol";
import {IEscrowVault} from "./interfaces/IEscrowVault.sol";

/// @notice OpenShop fiat Receipt Mirror adapter (build plan §4.5, §4.32).
/// The sole credit authority for EscrowVault: it verifies an EIP-712 `FundsHeld`
/// attestation signed by `requiredSignatures` distinct attestors (Anchor + OpenShop oracle
/// in v1; a third staked observer later), then credits the agreement. The naira itself
/// stays in Anchor's segregated account — this only records a non-transferable claim.
contract ReceiptMirrorAdapter is AccessControl, EIP712, ReentrancyGuard {
    bytes32 public constant ATTESTOR_MANAGER_ROLE = keccak256("ATTESTOR_MANAGER_ROLE");

    bytes32 private constant FUNDS_HELD_TYPEHASH = keccak256(
        "FundsHeld(bytes32 agreementId,uint256 amountKobo,bytes32 receiptNonce,uint256 expiry)"
    );

    IEscrowVault public immutable escrow;

    address[] public attestors;
    mapping(address => bool) public isAttestor;
    uint256 public requiredSignatures = 2; // v1: Anchor + OpenShop oracle (never below 2)

    event AttestedAndCredited(
        bytes32 indexed agreementId,
        bytes32 indexed receiptNonce,
        uint256 amountKobo
    );

    constructor(address escrow_, address[] memory initialAttestors) EIP712("OpenShop", "1") {
        escrow = IEscrowVault(escrow_);
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ATTESTOR_MANAGER_ROLE, msg.sender);
        for (uint256 i; i < initialAttestors.length; i++) {
            _addAttestor(initialAttestors[i]);
        }
        require(attestors.length >= requiredSignatures, "need >=2 attestors");
    }

    // ---------------------------------------------------------------- attestors

    function _addAttestor(address a) internal {
        require(a != address(0), "zero");
        require(!isAttestor[a], "already");
        isAttestor[a] = true;
        attestors.push(a);
    }

    function addAttestor(address a) external onlyRole(ATTESTOR_MANAGER_ROLE) {
        _addAttestor(a);
    }

    function removeAttestor(address a) external onlyRole(ATTESTOR_MANAGER_ROLE) {
        require(isAttestor[a], "not attestor");
        isAttestor[a] = false;
        require(_activeAttestorCount() >= requiredSignatures, "below threshold");
    }

    function _activeAttestorCount() internal view returns (uint256 count) {
        uint256 len = attestors.length;
        for (uint256 i; i < len; i++) {
            if (isAttestor[attestors[i]]) count++;
        }
    }

    // ---------------------------------------------------------------- attest + credit

    /// @notice Verifies a `FundsHeld` attestation from `requiredSignatures` distinct
    /// attestors and credits the escrow. `amountKobo` must equal the agreement's funded
    /// amount. `receiptNonce` is single-use (EscrowVault rejects replays).
    function attestAndCredit(
        bytes32 agreementId,
        uint256 amountKobo,
        bytes32 receiptNonce,
        uint256 expiry,
        bytes[] calldata signatures
    ) external nonReentrant {
        require(block.timestamp <= expiry, "expired");
        require(amountKobo == escrow.fundedAmountOf(agreementId), "amount mismatch");
        require(signatures.length == requiredSignatures, "wrong sig count");

        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(FUNDS_HELD_TYPEHASH, agreementId, amountKobo, receiptNonce, expiry))
        );

        for (uint256 i; i < signatures.length; i++) {
            address signer = ECDSA.recover(digest, signatures[i]);
            require(isAttestor[signer], "not attestor");
            for (uint256 j; j < i; j++) {
                require(ECDSA.recover(digest, signatures[j]) != signer, "duplicate signer");
            }
        }

        escrow.credit(agreementId, receiptNonce);
        emit AttestedAndCredited(agreementId, receiptNonce, amountKobo);
    }

    /// @notice Exposes the EIP-712 digest so off-chain signers and tests can sign it.
    function fundsHeldDigest(
        bytes32 agreementId,
        uint256 amountKobo,
        bytes32 receiptNonce,
        uint256 expiry
    ) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(FUNDS_HELD_TYPEHASH, agreementId, amountKobo, receiptNonce, expiry))
        );
    }
}
