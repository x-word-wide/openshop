// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BasePaymaster} from "account-abstraction/core/BasePaymaster.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {SIG_VALIDATION_FAILED, SIG_VALIDATION_SUCCESS} from "account-abstraction/core/Helpers.sol";

/// @notice OpenShop ERC-4337 paymaster (build plan §4.4) — sponsors gas for approved
/// UserOps (batched `markBoxes()`, reveal keepers, …) funded by the 7% treasury share,
/// with **no per-tap sponsor fee in v1**. Sponsorship is gated to a whitelist of target
/// contracts, so the paymaster never funds arbitrary transfers. If the deposit is dry the
/// EntryPoint rejects the op (it queues; state is never lost — §11).
contract OpenShopPaymaster is BasePaymaster {
    mapping(address => bool) public allowedTargets;

    bytes4 internal constant EXECUTE_SELECTOR = bytes4(keccak256("execute(address,uint256,bytes)"));

    event TargetAdded(address indexed target);
    event TargetRemoved(address indexed target);

    constructor(IEntryPoint _entryPoint) BasePaymaster(_entryPoint) {}

    function addTarget(address target) external onlyOwner {
        allowedTargets[target] = true;
        emit TargetAdded(target);
    }

    function removeTarget(address target) external onlyOwner {
        allowedTargets[target] = false;
        emit TargetRemoved(target);
    }

    function _validatePaymasterUserOp(
        PackedUserOperation calldata userOp,
        bytes32, // userOpHash (unused)
        uint256 // maxCost (unused)
    ) internal view override returns (bytes memory context, uint256 validationData) {
        // Only sponsor ops whose target is whitelisted (FoodBarn markBoxes, reveal keepers…).
        if (!allowedTargets[_extractTarget(userOp.callData)]) {
            return ("", SIG_VALIDATION_FAILED);
        }
        return ("", SIG_VALIDATION_SUCCESS);
    }

    /// @dev Extract the target from the account's `execute(target, value, data)` calldata.
    function _extractTarget(bytes calldata callData) internal pure returns (address) {
        if (callData.length < 4) return address(0);
        if (bytes4(callData[0:4]) != EXECUTE_SELECTOR) return address(0);
        (address target,) = abi.decode(callData[4:], (address, uint256));
        return target;
    }

    /// @dev No charge — free sponsorship funded by the treasury (§4.4).
    function _postOp(PostOpMode, bytes calldata, uint256, uint256) internal override {
        // no-op
    }
}
