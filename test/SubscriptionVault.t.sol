// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SubscriptionVault} from "../src/SubscriptionVault.sol";

contract SubscriptionVaultTest is Test {
    SubscriptionVault internal vault;

    address internal buyer = address(0xA11CE);
    address internal seller = address(0xB0B);

    function setUp() public {
        vault = new SubscriptionVault(address(this));
    }

    function _create() internal returns (bytes32 id) {
        vm.prank(buyer);
        id = vault.createSubscription(buyer, seller, 100, 5, 100, 2 days); // 100 kobo/cycle, 5 cycles, 1% fee
    }

    function _fulfill(bytes32 id, uint256 cycle) internal {
        vm.prank(seller);
        vault.fulfillCycle(id, cycle);
    }

    function _release(bytes32 id, uint256 cycle) internal {
        vm.prank(buyer);
        vault.releaseCycle(id, cycle);
    }

    function test_create_fundsUpfront() public {
        bytes32 id = _create();
        SubscriptionVault.Subscription memory s = vault.getSubscription(id);
        assertEq(s.fundedAmount, 505); // 5*100 + 5 (1% fee)
        assertEq(s.protocolFee, 5);
        assertEq(uint256(s.status), uint256(SubscriptionVault.SubStatus.FUNDED));
        assertTrue(vault.conservationHolds(id));
    }

    // ------------------------------------------------------------- partial / full release

    function test_partialRelease_transitions() public {
        bytes32 id = _create();
        _fulfill(id, 0);
        _release(id, 0);

        SubscriptionVault.Subscription memory s = vault.getSubscription(id);
        assertEq(s.releasedCycles, 1);
        assertEq(uint256(s.status), uint256(SubscriptionVault.SubStatus.FUNDED)); // partial
        assertEq(vault.releasedAmountOf(id), 100);
        assertTrue(vault.conservationHolds(id));
    }

    function test_fullRelease() public {
        bytes32 id = _create();
        for (uint256 i = 0; i < 5; i++) {
            _fulfill(id, i);
            _release(id, i);
        }
        SubscriptionVault.Subscription memory s = vault.getSubscription(id);
        assertEq(uint256(s.status), uint256(SubscriptionVault.SubStatus.RELEASED));
        assertEq(s.releasedCycles, 5);
        assertTrue(vault.conservationHolds(id));
    }

    function test_autoRelease_afterWindow() public {
        bytes32 id = _create();
        _fulfill(id, 0);
        vm.warp(block.timestamp + 2 days + 1);
        vault.autoReleaseCycle(id, 0); // anyone (keeper)
        assertEq(vault.releasedAmountOf(id), 100);
        assertTrue(vault.conservationHolds(id));
    }

    // ------------------------------------------------------------- single-cycle dispute

    function test_singleCycleDispute_isolates() public {
        bytes32 id = _create();
        _fulfill(id, 0);
        _fulfill(id, 1);

        vm.prank(buyer);
        vault.raiseCycleDispute(id, 1); // dispute cycle 1 only

        // cycle 1 is frozen
        vm.prank(buyer);
        vm.expectRevert(SubscriptionVault.BadState.selector);
        vault.releaseCycle(id, 1);

        // cycle 0 is unaffected
        _release(id, 0);
        assertEq(vault.releasedAmountOf(id), 100);
        assertTrue(vault.conservationHolds(id));
    }

    function test_resolveDispute_buyerWins_refundsCycle() public {
        bytes32 id = _create();
        _fulfill(id, 0);
        vm.prank(buyer);
        vault.raiseCycleDispute(id, 0);

        vault.resolveCycleDispute(id, true); // buyer wins -> refund that cycle
        SubscriptionVault.Subscription memory s = vault.getSubscription(id);
        assertEq(s.refunded, 100); // one cycle's tranche refunded
        assertEq(s.disputedCycle, vault.NO_DISPUTE());
        assertTrue(vault.conservationHolds(id));
    }

    // ------------------------------------------------------------- cancellation

    function test_cancel_refundsUnusedCycles() public {
        bytes32 id = _create();
        _fulfill(id, 0);
        _release(id, 0);
        _fulfill(id, 1);
        _release(id, 1); // 2 of 5 released

        vm.prank(buyer);
        vault.cancel(id);

        SubscriptionVault.Subscription memory s = vault.getSubscription(id);
        assertEq(uint256(s.status), uint256(SubscriptionVault.SubStatus.CANCELLED));
        assertEq(s.refunded, 300); // 3 unused cycles × 100
        assertFalse(s.feeRefunded); // fee kept
        assertTrue(vault.conservationHolds(id));
    }

    function test_sellerCancel_refundsAll() public {
        bytes32 id = _create();
        vm.prank(seller);
        vault.sellerCancel(id);

        SubscriptionVault.Subscription memory s = vault.getSubscription(id);
        assertEq(s.refunded, 505); // full funded amount (fee included)
        assertTrue(s.feeRefunded);
        assertTrue(vault.conservationHolds(id));
    }
}
