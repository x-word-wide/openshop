// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IEAS} from "../../src/interfaces/IEAS.sol";

/// @notice Test-only EAS harness (NOT production code).
contract MockEAS {
    uint256 private _nonce;
    mapping(bytes32 => bytes) public attestationData;

    function attest(IEAS.AttestationRequest calldata request) external payable returns (bytes32 uid) {
        uid = keccak256(abi.encode(++_nonce, request.schema, request.data.recipient, request.data.data));
        attestationData[uid] = request.data.data;
        return uid;
    }

    function getAttestation(bytes32 uid) external view returns (bool, uint64, bool, bytes32, bytes memory) {
        return (true, 0, true, bytes32(0), attestationData[uid]);
    }
}
