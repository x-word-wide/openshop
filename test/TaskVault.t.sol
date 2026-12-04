// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TaskVault} from "../src/TaskVault.sol";

contract TaskVaultTest is Test {
    TaskVault internal vault;

    address internal poster = address(0xA11CE);
    address internal handler = address(0xB0B);
    bytes32 internal constant PICK = bytes32(uint256(0x1111));
    bytes32 internal constant DROP = bytes32(uint256(0x2222));

    function setUp() public {
        vault = new TaskVault(address(this));
    }

    function _post() internal returns (bytes32 id) {
        vm.prank(poster);
        id = vault.postTask(
            poster,
            keccak256("title"),
            keccak256("desc"),
            keccak256("loc"),
            block.timestamp + 7 days,
            10000, // ₦100 fee
            keccak256(abi.encodePacked(PICK)),
            keccak256(abi.encodePacked(DROP)),
            TaskVault.ProofType.PHOTO,
            bytes32(0), // any proof accepted
            2 days
        );
    }

    function _acceptAndFund(bytes32 id) internal {
        vm.prank(handler);
        vault.accept(id);
        vault.fund(id); // address(this) holds CREDITOR_ROLE
    }

    function _pickedUp(bytes32 id) internal {
        vm.prank(handler);
        vault.pickup(id, PICK);
    }

    // ------------------------------------------------------------- two-code proof

    function test_pickup_requiresPickCode() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        vm.prank(handler);
        vm.expectRevert(TaskVault.BadCode.selector);
        vault.pickup(id, bytes32(uint256(0xDEAD))); // wrong PICK code
    }

    function test_complete_requiresDropCode() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);
        vm.prank(handler);
        vm.expectRevert(TaskVault.BadCode.selector);
        vault.complete(id, bytes32(uint256(0xDEAD)), keccak256("proof")); // wrong DROP code
    }

    function test_handlerCannotCompleteWithoutDropoff() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);

        // correct DROP code + proof -> AWAITING_CONFIRMATION
        vm.prank(handler);
        vault.complete(id, DROP, keccak256("proof"));
        assertEq(uint256(vault.statusOf(id)), uint256(TaskVault.Status.AWAITING_CONFIRMATION));
    }

    function test_complete_requiresProof() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);
        vm.prank(handler);
        vm.expectRevert(TaskVault.BadProof.selector);
        vault.complete(id, DROP, bytes32(0)); // no proof
    }

    // ------------------------------------------------------------- confirm / auto-release

    function test_confirm_releasesFee() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);
        vm.prank(handler);
        vault.complete(id, DROP, keccak256("proof"));

        vm.prank(poster);
        vault.confirm(id);

        TaskVault.Task memory t = vault.getTask(id);
        assertEq(uint256(t.status), uint256(TaskVault.Status.COMPLETED));
        assertEq(t.handlerFeeReleased, 10000);
        assertTrue(vault.conservationHolds(id));
    }

    function test_autoRelease_afterWindow() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);
        vm.prank(handler);
        vault.complete(id, DROP, keccak256("proof"));

        vm.warp(block.timestamp + 2 days + 1);
        vault.autoRelease(id); // anyone (keeper)

        TaskVault.Task memory t = vault.getTask(id);
        assertEq(uint256(t.status), uint256(TaskVault.Status.COMPLETED));
        assertEq(t.handlerFeeReleased, 10000);
    }

    function test_autoRelease_beforeWindow_reverts() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);
        vm.prank(handler);
        vault.complete(id, DROP, keccak256("proof"));

        vm.expectRevert(TaskVault.BadState.selector);
        vault.autoRelease(id); // window not passed
    }

    // ------------------------------------------------------------- cancel

    function test_cancelBeforePickup_refunds() public {
        bytes32 id = _post();
        _acceptAndFund(id);

        vm.prank(poster);
        vault.cancel(id);

        TaskVault.Task memory t = vault.getTask(id);
        assertEq(uint256(t.status), uint256(TaskVault.Status.CANCELLED));
        assertEq(t.posterRefund, 10000);
        assertTrue(vault.conservationHolds(id));
    }

    function test_cancelAfterPickup_reverts() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);

        vm.prank(poster);
        vm.expectRevert(TaskVault.BadState.selector);
        vault.cancel(id);
    }

    // ------------------------------------------------------------- dispute

    function test_dispute_afterPickup() public {
        bytes32 id = _post();
        _acceptAndFund(id);
        _pickedUp(id);

        vm.prank(poster);
        vault.raiseDispute(id);
        assertEq(uint256(vault.statusOf(id)), uint256(TaskVault.Status.DISPUTED));
    }

    function test_dispute_beforePickup_reverts() public {
        bytes32 id = _post();
        _acceptAndFund(id); // FUNDED, not picked up

        vm.prank(poster);
        vm.expectRevert(TaskVault.BadState.selector);
        vault.raiseDispute(id);
    }

    // ------------------------------------------------------------- service-job proof variants

    function test_proofVariant_requiredHash() public {
        vm.prank(poster);
        bytes32 id = vault.postTask(
            poster, keccak256("t"), keccak256("d"), keccak256("l"),
            block.timestamp + 7 days, 10000,
            keccak256(abi.encodePacked(PICK)), keccak256(abi.encodePacked(DROP)),
            TaskVault.ProofType.GPS,
            keccak256("expected-proof"), // required proof hash
            2 days
        );
        _acceptAndFund(id);
        _pickedUp(id);

        // wrong proof -> reverts
        vm.prank(handler);
        vm.expectRevert(TaskVault.BadProof.selector);
        vault.complete(id, DROP, keccak256("wrong"));

        // matching proof -> ok
        vm.prank(handler);
        vault.complete(id, DROP, keccak256("expected-proof"));
        assertEq(uint256(vault.statusOf(id)), uint256(TaskVault.Status.AWAITING_CONFIRMATION));
    }
}
