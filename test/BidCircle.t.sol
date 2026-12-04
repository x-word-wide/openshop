// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {BidCircle} from "../src/BidCircle.sol";

contract BidCircleTest is Test {
    BidCircle internal circle;

    address internal A = address(0xA11CE);
    address internal B = address(0xB0B);
    address internal C = address(0xC0FFEE);
    bytes32 internal constant SALT = keccak256("salt");

    function setUp() public {
        circle = new BidCircle(3, 100, address(this)); // 3 seats, ₦1 (100 kobo)/cycle
        _join(A);
        _join(B);
        _join(C);
        _contribute(A, 0);
        _contribute(B, 1);
        _contribute(C, 2);
    }

    function _join(address m) internal {
        vm.prank(m);
        circle.join();
    }

    function _contribute(address m, uint256 nonce) internal {
        circle.contribute(m, bytes32(nonce + 1)); // address(this) holds RECEIPT_MIRROR_ROLE
    }

    function _bid(address m, uint256 discount) internal {
        vm.startPrank(m);
        circle.commitBid(keccak256(abi.encodePacked(discount, SALT)));
        circle.revealBid(discount, SALT);
        vm.stopPrank();
    }

    function test_lowestDiscountWins() public {
        _bid(A, 50);
        _bid(B, 10); // lowest discount
        _bid(C, 30);

        circle.settle();

        assertTrue(circle.hasTaken(B)); // B took the pot
        assertEq(circle.totalPaidOut(), 290); // 300 - 10
        assertEq(circle.patiencePool(), 10);
        assertTrue(circle.conserved());
    }

    function test_noBidFallback_longestWaiterAtPar() public {
        // no bids -> A (join order 0) takes the pot at par
        circle.settle();

        assertTrue(circle.hasTaken(A));
        assertEq(circle.totalPaidOut(), 300);
        assertEq(circle.patiencePool(), 0);
        assertTrue(circle.conserved());
    }

    function test_revealBindsDiscount() public {
        vm.prank(A);
        circle.commitBid(keccak256(abi.encodePacked(uint256(50), SALT)));

        vm.prank(A);
        vm.expectRevert("bad reveal");
        circle.revealBid(40, SALT); // committed to 50, reveals 40
    }

    function test_discountCannotExceedPot() public {
        vm.prank(A);
        circle.commitBid(keccak256(abi.encodePacked(uint256(300), SALT))); // == pot

        vm.prank(A);
        vm.expectRevert("discount >= pot");
        circle.revealBid(300, SALT);
    }

    function test_pastRecipient_cannotBid() public {
        circle.settle(); // cycle 0: A wins at par

        // cycle 1: everyone contributes again
        _contribute(A, 10);
        _contribute(B, 11);
        _contribute(C, 12);

        vm.prank(A); // A has already taken
        vm.expectRevert("not eligible");
        circle.commitBid(keccak256(abi.encodePacked(uint256(10), SALT)));
    }

    function test_multiCycle_conservation() public {
        _bid(B, 20);
        circle.settle(); // cycle 0: B wins (discount 20)
        assertEq(circle.patiencePool(), 20);

        _contribute(A, 100);
        _contribute(B, 101);
        _contribute(C, 102);
        _bid(C, 5);
        circle.settle(); // cycle 1: C wins (discount 5)
        assertEq(circle.patiencePool(), 25);
        assertEq(circle.totalPaidOut(), 575); // (300-20) + (300-5)
        assertTrue(circle.conserved());
    }
}
