// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FoodBarnVault} from "../src/FoodBarnVault.sol";

contract FoodBarnVaultTest is Test {
    FoodBarnVault internal vault;

    address internal constant USER = address(0xA11CE);

    function setUp() public {
        vault = new FoodBarnVault(address(this));
    }

    function test_fundWallet() public {
        vault.fundWallet(USER, 10_000, keccak256("n1"));
        (uint256 available, , , ) = vault.balanceOf(USER);
        assertEq(available, 10_000);
        assertTrue(vault.conserved());
    }

    function test_markBoxesSplits90_10() public {
        vault.fundWallet(USER, 10_000, keccak256("n1"));
        vm.prank(USER);
        vault.markBoxes(10_000);
        (, uint256 foodPool, , uint256 pendingFee) = vault.balanceOf(USER);
        assertEq(foodPool, 9_000); // 90%
        assertEq(pendingFee, 1_000); // 10%
        assertTrue(vault.conserved());
    }

    function test_mintFoodOnly() public {
        vault.mintFoodOnly(USER, 5_000, keccak256("n1"));
        (, , uint256 foodOnly, ) = vault.balanceOf(USER);
        assertEq(foodOnly, 5_000);
    }

    function test_foodOnlyNotRefundedAsCash() public {
        vault.fundWallet(USER, 10_000, keccak256("n1"));
        vault.mintFoodOnly(USER, 5_000, keccak256("n2"));
        vm.prank(USER);
        vault.refund();
        // cash-equivalent (available 10000) refunded; foodOnly stays food-only
        (, , uint256 foodOnly, ) = vault.balanceOf(USER);
        assertEq(foodOnly, 5_000);
        assertEq(vault.totalRefunded(), 10_000);
        assertTrue(vault.conserved());
    }

    function test_dispatchMovesFoodAndFee() public {
        vault.fundWallet(USER, 10_000, keccak256("n1"));
        vm.prank(USER);
        vault.markBoxes(10_000);
        vault.dispatch(USER, 9_000);
        assertEq(vault.totalPaidOut(), 9_000);
        assertEq(vault.totalTreasury(), 1_000);
        assertTrue(vault.conserved());
    }

    function test_refundReturnsFullUnusedIncludingFee() public {
        vault.fundWallet(USER, 10_000, keccak256("n1"));
        vm.prank(USER);
        vault.markBoxes(5_000); // 4500 food + 500 fee; 5000 stays available
        vm.prank(USER);
        vault.refund();
        assertEq(vault.totalRefunded(), 10_000); // 5000 available + 4500 pool + 500 fee
        assertTrue(vault.conserved());
    }

    function test_nonceReplayRejected() public {
        vault.fundWallet(USER, 10_000, keccak256("n1"));
        vm.expectRevert("replayed");
        vault.fundWallet(USER, 10_000, keccak256("n1"));
    }

    function test_markInsufficient() public {
        vault.fundWallet(USER, 5_000, keccak256("n1"));
        vm.prank(USER);
        vm.expectRevert("insufficient");
        vault.markBoxes(10_000);
    }

    function testFuzz_conservation(uint256 amount, uint256 seed) public {
        amount = bound(amount, 2, 1_000_000 ether);
        uint256 mark = bound(seed, 2, amount);
        vault.fundWallet(USER, amount, keccak256(abi.encode(seed)));
        vm.prank(USER);
        vault.markBoxes(mark);
        vault.dispatch(USER, (mark * 9_000) / 10_000);
        assertTrue(vault.conserved());
    }
}
