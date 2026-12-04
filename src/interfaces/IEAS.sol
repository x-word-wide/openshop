// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal EAS (Ethereum Attestation Service) surface (build plan §3/§4.3/§4.8).
/// EAS is an L0 dependency (deployed `0x4200000000000000000000000000000000000021` on
/// OP-stack chains) — called via this narrow interface, never redeployed.
interface IEAS {
    struct AttestationRequestData {
        address recipient;
        uint64 expirationTime;
        bool revocable;
        bytes32 refUID;
        bytes data;
        uint256 value;
    }

    struct AttestationRequest {
        bytes32 schema;
        AttestationRequestData data;
    }

    function attest(AttestationRequest calldata request) external payable returns (bytes32 uid);

    function getAttestation(bytes32 uid)
        external
        view
        returns (bool, uint64, bool, bytes32, bytes memory);
}
