// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {SlotTrade} from "../src/SlotTrade.sol";

contract SlotTradeTest is Test {
    SlotTrade internal st;

    address internal constant SELLER = address(0xB0B);
    address internal constant BUYER = address(0xA11CE);

    function setUp() public {
        st = new SlotTrade(address(this));
    }

    function _listAndBid(uint256 askPrice) internal returns (uint256 slotId) {
        st.credit(BUYER, 500_000, keccak256("buyer-funds")); // ₦5,000 in kobo
        vm.prank(SELLER);
        slotId = st.listSlot(askPrice);
        vm.prank(BUYER);
        st.bidOnSlot(slotId);
    }

    function test_listAndBid() public {
        uint256 slotId = _listAndBid(50_000); // ask ₦500
        assertEq(uint256(st.statusOf(slotId)), uint256(SlotTrade.Status.BID));
        assertEq(st.totalLocked(), 150_000); // 50_000 bid + 100_000 fee
        assertEq(st.balances(BUYER), 350_000); // 500_000 - 150_000
        assertTrue(st.conserved());
    }

    function test_acceptSlot() public {
        uint256 slotId = _listAndBid(50_000);
        vm.prank(SELLER);
        st.acceptSlot(slotId);
        assertEq(uint256(st.statusOf(slotId)), uint256(SlotTrade.Status.ACCEPTED));
        assertEq(st.balances(SELLER), 50_000); // 100% bid to seller
        assertEq(st.totalFees(), 100_000); // ₦1,000 to FoodBarn
        assertEq(st.totalLocked(), 0);
        assertTrue(st.conserved());
    }

    function test_declineSlot() public {
        uint256 slotId = _listAndBid(50_000);
        vm.prank(SELLER);
        st.declineSlot(slotId);
        assertEq(uint256(st.statusOf(slotId)), uint256(SlotTrade.Status.DECLINED));
        assertEq(st.balances(BUYER), 500_000); // full refund (bid + fee)
        assertEq(st.totalFees(), 0); // no fee on decline
        assertTrue(st.conserved());
    }

    function test_freezeSlot() public {
        uint256 slotId = _listAndBid(50_000);
        st.freezeSlot(slotId); // anyone (T-24h freeze)
        assertEq(uint256(st.statusOf(slotId)), uint256(SlotTrade.Status.FROZEN));
        assertEq(st.balances(BUYER), 500_000); // full refund
        assertTrue(st.conserved());
    }

    function test_selfBidRejected() public {
        vm.prank(SELLER);
        uint256 slotId = st.listSlot(50_000);
        st.credit(SELLER, 500_000, keccak256("seller-funds"));
        vm.prank(SELLER);
        vm.expectRevert("self-bid");
        st.bidOnSlot(slotId);
    }

    function testFuzz_conservation(uint256 askPrice) public {
        askPrice = bound(askPrice, 1, 400_000);
        st.credit(BUYER, 1_000_000, keccak256("n"));
        vm.prank(SELLER);
        uint256 slotId = st.listSlot(askPrice);
        vm.prank(BUYER);
        st.bidOnSlot(slotId); // locks ask + 100_000
        assertTrue(st.conserved());

        vm.prank(SELLER);
        if (askPrice % 2 == 0) st.acceptSlot(slotId);
        else st.declineSlot(slotId);
        assertTrue(st.conserved());
    }
}
