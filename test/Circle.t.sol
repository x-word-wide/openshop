// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Circle} from "../src/Circle.sol";

contract CircleTest is Test {
    Circle internal circle;

    address internal constant M1 = address(0xA11CE);
    address internal constant M2 = address(0xB0B);
    address internal constant M3 = address(0xC0FFEE);

    function setUp() public {
        circle = new Circle(3, 100, address(this)); // 3 members, ₦1.00 each (100 kobo)
    }

    function _joinAll() internal {
        vm.prank(M1);
        circle.join();
        vm.prank(M2);
        circle.join();
        vm.prank(M3);
        circle.join();
    }

    function _contributeAll(uint256 nonceSeed) internal {
        circle.contribute(M1, keccak256(abi.encode(nonceSeed, 1)));
        circle.contribute(M2, keccak256(abi.encode(nonceSeed, 2)));
        circle.contribute(M3, keccak256(abi.encode(nonceSeed, 3)));
    }

    function test_joinFull() public {
        _joinAll();
        vm.prank(address(0xDEAD));
        vm.expectRevert("circle full");
        circle.join();
    }

    function test_noDoubleJoin() public {
        vm.prank(M1);
        circle.join();
        vm.prank(M1);
        vm.expectRevert("already joined");
        circle.join();
    }

    function test_noDoubleContributeSameCycle() public {
        _joinAll();
        _contributeAll(1);
        vm.expectRevert("already contributed");
        circle.contribute(M1, keccak256("extra"));
    }

    function test_settleLongestWaiter() public {
        _joinAll();
        _contributeAll(1);
        // M1 joined first → wins the first pot
        circle.settle();
        assertTrue(circle.hasTaken(M1));
        assertFalse(circle.hasTaken(M2));
        assertEq(circle.cycle(), 1);
        assertEq(circle.totalPaidOut(), 300);
        assertTrue(circle.conserved());
    }

    function test_noPartialPot() public {
        _joinAll();
        circle.contribute(M1, keccak256("n1"));
        circle.contribute(M2, keccak256("n2"));
        // only 2 of 3 contributed → pot not whole
        vm.expectRevert("pot not whole");
        circle.settle();
    }

    function test_fullTermConservation() public {
        _joinAll();
        // 3 cycles
        for (uint256 c = 0; c < 3; c++) {
            _contributeAll(c);
            circle.settle();
        }
        assertEq(circle.totalCredited(), 900); // 3 members × 3 cycles × 100
        assertEq(circle.totalPaidOut(), 900); // 3 pots × 300
        assertEq(circle.collected(), 0);
        assertTrue(circle.conserved());
        // every member took exactly once
        assertTrue(circle.hasTaken(M1));
        assertTrue(circle.hasTaken(M2));
        assertTrue(circle.hasTaken(M3));
    }

    function test_rotationOrder() public {
        _joinAll();
        // cycle 1: M1 (earliest join)
        _contributeAll(1);
        circle.settle();
        assertTrue(circle.hasTaken(M1));
        // cycle 2: M2 (next earliest not-taken)
        _contributeAll(2);
        circle.settle();
        assertTrue(circle.hasTaken(M2));
        // cycle 3: M3
        _contributeAll(3);
        circle.settle();
        assertTrue(circle.hasTaken(M3));
    }
}
