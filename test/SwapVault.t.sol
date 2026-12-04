// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SwapVault} from "../src/SwapVault.sol";

contract SwapVaultTest is Test {
    SwapVault internal vault;

    address internal initiator = address(0xA11CE);
    address internal counterparty = address(0xB0B);
    bytes32 internal constant PROOF = keccak256("handoff-proof");

    function setUp() public {
        vault = new SwapVault(address(this));
    }

    function _create() internal returns (bytes32 id) {
        vm.prank(initiator);
        id = vault.createSwap(
            initiator,
            counterparty,
            keccak256("item-i"),
            keccak256("want-i"),
            keccak256("item-c"),
            keccak256("want-c")
        );
    }

    function _acceptBoth(bytes32 id) internal {
        vm.prank(initiator);
        vault.accept(id);
        vm.prank(counterparty);
        vault.accept(id);
    }

    function _fullSequence(bytes32 id) internal {
        vm.prank(initiator);
        vault.send(id, PROOF);
        vm.prank(counterparty);
        vault.confirm(id);
        vm.prank(counterparty);
        vault.send(id, PROOF);
        vm.prank(initiator);
        vault.confirm(id);
    }

    // ------------------------------------------------------------- acceptance

    function test_bothAccept_locksFees() public {
        bytes32 id = _create();
        _acceptBoth(id);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(uint256(s.status), uint256(SwapVault.Status.FEES_LOCKED));
        assertEq(s.totalFees, 2 * vault.protectionFee());
    }

    // ------------------------------------------------------------- full sequence

    function test_fullSwap_completesAndKeepsFees() public {
        bytes32 id = _create();
        _acceptBoth(id);
        _fullSequence(id);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(uint256(s.status), uint256(SwapVault.Status.COMPLETED));
        assertEq(s.feesKept, s.totalFees); // both fees kept as service revenue
        assertTrue(vault.conservationHolds(id));
    }

    function test_sendOrderEnforced() public {
        bytes32 id = _create();
        _acceptBoth(id);

        // counterparty cannot send before the initiator
        vm.prank(counterparty);
        vm.expectRevert(SwapVault.BadState.selector);
        vault.send(id, PROOF);
    }

    function test_send_requiresProof() public {
        bytes32 id = _create();
        _acceptBoth(id);
        vm.prank(initiator);
        vm.expectRevert(SwapVault.ZeroHash.selector);
        vault.send(id, bytes32(0));
    }

    // ------------------------------------------------------------- cancellation

    function test_cancelBeforeSend_refundsBoth() public {
        bytes32 id = _create();
        _acceptBoth(id);

        vm.prank(counterparty);
        vault.cancel(id);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(uint256(s.status), uint256(SwapVault.Status.CANCELLED));
        assertEq(s.initiatorRefund, s.protectionFee);
        assertEq(s.counterpartyRefund, s.protectionFee);
        assertTrue(vault.conservationHolds(id));
    }

    function test_cancelAfterSend_reverts() public {
        bytes32 id = _create();
        _acceptBoth(id);
        vm.prank(initiator);
        vault.send(id, PROOF); // item sent

        vm.prank(initiator);
        vm.expectRevert(SwapVault.BadState.selector);
        vault.cancel(id);
    }

    // ------------------------------------------------------------- dispute outcomes

    function _dispute() internal returns (bytes32 id) {
        id = _create();
        _acceptBoth(id);
        vm.prank(initiator);
        vault.send(id, PROOF); // INITIATOR_SENT
        vm.prank(counterparty);
        vault.raiseDispute(id);
    }

    function test_dispute_refundBoth() public {
        bytes32 id = _dispute();
        vault.resolveDispute(id, SwapVault.DisputeOutcome.REFUND_BOTH);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(s.initiatorRefund, s.protectionFee);
        assertEq(s.counterpartyRefund, s.protectionFee);
        assertEq(s.feesKept, 0);
        assertTrue(vault.conservationHolds(id));
    }

    function test_dispute_refundInitiator() public {
        bytes32 id = _dispute();
        vault.resolveDispute(id, SwapVault.DisputeOutcome.REFUND_INITIATOR);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(s.initiatorRefund, s.protectionFee);
        assertEq(s.feesKept, s.protectionFee);
        assertEq(s.counterpartyRefund, 0);
        assertTrue(vault.conservationHolds(id));
    }

    function test_dispute_refundCounterparty() public {
        bytes32 id = _dispute();
        vault.resolveDispute(id, SwapVault.DisputeOutcome.REFUND_COUNTERPARTY);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(s.counterpartyRefund, s.protectionFee);
        assertEq(s.feesKept, s.protectionFee);
        assertEq(s.initiatorRefund, 0);
        assertTrue(vault.conservationHolds(id));
    }

    function test_dispute_platformKeeps() public {
        bytes32 id = _dispute();
        vault.resolveDispute(id, SwapVault.DisputeOutcome.PLATFORM_KEEPS);

        SwapVault.Swap memory s = vault.getSwap(id);
        assertEq(s.feesKept, s.totalFees);
        assertEq(s.initiatorRefund, 0);
        assertEq(s.counterpartyRefund, 0);
        assertTrue(vault.conservationHolds(id));
    }
}
