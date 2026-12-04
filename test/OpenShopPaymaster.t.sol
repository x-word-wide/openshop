// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {EntryPoint} from "account-abstraction/core/EntryPoint.sol";
import {PackedUserOperation} from "account-abstraction/interfaces/PackedUserOperation.sol";
import {OpenShopPaymaster} from "../src/OpenShopPaymaster.sol";

contract OpenShopPaymasterTest is Test {
    EntryPoint internal entryPoint;
    OpenShopPaymaster internal paymaster;

    address internal constant TARGET = address(0xCAFE);

    function setUp() public {
        entryPoint = new EntryPoint();
        paymaster = new OpenShopPaymaster(entryPoint);
        paymaster.addTarget(TARGET);
    }

    function _userOp(bytes memory callData) internal view returns (PackedUserOperation memory) {
        return PackedUserOperation({
            sender: address(0xA11CE),
            nonce: 0,
            initCode: "",
            callData: callData,
            accountGasLimits: bytes32(0),
            preVerificationGas: 0,
            gasFees: bytes32(0),
            paymasterAndData: abi.encodePacked(address(paymaster)),
            signature: ""
        });
    }

    function _execute(address target) internal pure returns (bytes memory) {
        return abi.encodeWithSelector(bytes4(keccak256("execute(address,uint256,bytes)")), target, uint256(0), bytes(""));
    }

    function test_whitelistedTarget_approved() public {
        PackedUserOperation memory op = _userOp(_execute(TARGET));
        vm.prank(address(entryPoint));
        (bytes memory context, uint256 vd) = paymaster.validatePaymasterUserOp(op, bytes32(0), 0);
        assertEq(vd, 0); // SIG_VALIDATION_SUCCESS
        assertEq(context.length, 0);
    }

    function test_nonWhitelistedTarget_rejected() public {
        PackedUserOperation memory op = _userOp(_execute(address(0xBEEF)));
        vm.prank(address(entryPoint));
        (, uint256 vd) = paymaster.validatePaymasterUserOp(op, bytes32(0), 0);
        assertEq(vd, 1); // SIG_VALIDATION_FAILED
    }

    function test_removeTarget_rejects() public {
        paymaster.removeTarget(TARGET);
        PackedUserOperation memory op = _userOp(_execute(TARGET));
        vm.prank(address(entryPoint));
        (, uint256 vd) = paymaster.validatePaymasterUserOp(op, bytes32(0), 0);
        assertEq(vd, 1);
    }
}
