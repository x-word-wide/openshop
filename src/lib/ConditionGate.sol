// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice OpenShop condition gates (build plan §4.27) — the generic, on-chain-evaluable
/// conditions a Deal Engine template can combine. External-oracle conditions (qrScanned,
/// gpsWithinGeofence, umaAssertion, multisigApproval, externalAttestation) are represented
/// by their own modules and resolved via the oracle — not evaluated here.
library ConditionGate {
    enum ConditionType {
        TIME_REACHED,
        PROOF_HASH_MATCHES,
        AUTO_RELEASE_AFTER_WINDOW
    }

    struct Condition {
        ConditionType conditionType;
        bytes32 arg1; // TIME_REACHED: threshold timestamp · PROOF_HASH_MATCHES: expected hash · AUTO_RELEASE: window start
        bytes32 arg2; // AUTO_RELEASE: window duration (seconds)
    }

    /// @dev Evaluate a condition against a proof payload and the current time.
    function evaluate(Condition memory c, bytes memory proof, uint256 now_) internal pure returns (bool) {
        if (c.conditionType == ConditionType.TIME_REACHED) {
            return now_ >= uint256(c.arg1);
        }
        if (c.conditionType == ConditionType.PROOF_HASH_MATCHES) {
            return c.arg1 == keccak256(proof);
        }
        if (c.conditionType == ConditionType.AUTO_RELEASE_AFTER_WINDOW) {
            return now_ >= uint256(c.arg1) + uint256(c.arg2);
        }
        return false;
    }

    /// @dev All conditions in a template's set must hold (AND).
    function evaluateAll(Condition[] memory conditions, bytes memory proof, uint256 now_) internal pure returns (bool) {
        for (uint256 i = 0; i < conditions.length; i++) {
            if (!evaluate(conditions[i], proof, now_)) return false;
        }
        return true;
    }
}
