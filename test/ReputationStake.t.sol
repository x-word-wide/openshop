// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ReputationStake} from "../src/ReputationStake.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

contract ReputationStakeTest is Test {
    ReputationStake internal reputation;
    KYCRegistry internal kyc;
    MockERC20 internal token;

    address internal feeSource = address(0xFEE);
    address internal resolver = address(0xDEC1DE);

    bytes32 internal constant HANDLE = keccak256("shop_a");
    bytes32 internal constant HANDLE2 = keccak256("shop_b");

    address internal alice = address(0xA11CE);
    address internal bob = address(0xB0B);
    bytes32 internal constant ALICE_N = keccak256("alice-nullifier");
    bytes32 internal constant BOB_N = keccak256("bob-nullifier");

    function setUp() public {
        kyc = new KYCRegistry(address(this)); // this = verifier
        token = new MockERC20();
        reputation = new ReputationStake(token, kyc);

        reputation.grantRole(reputation.FEE_ROLE(), feeSource);
        reputation.grantRole(reputation.SLASH_ROLE(), resolver);

        _kyc(alice, ALICE_N);
        _kyc(bob, BOB_N);
        token.mint(alice, 1000 ether);
        token.mint(bob, 1000 ether);
        token.mint(feeSource, 1000 ether);
    }

    function _kyc(address account, bytes32 nullifier) internal {
        kyc.setKyc(nullifier, 2, bytes2("NG"));
        kyc.linkAccount(account, nullifier);
    }

    function _stake(address staker, bytes32 handle, uint256 amount) internal {
        vm.startPrank(staker);
        token.approve(address(reputation), amount);
        reputation.stake(handle, amount);
        vm.stopPrank();
    }

    // ------------------------------------------------------------- staking

    function test_stake_requiresKyc() public {
        vm.startPrank(address(0x9999));
        token.mint(address(0x9999), 100 ether);
        token.approve(address(reputation), 100 ether);
        vm.expectRevert(ReputationStake.KycRequired.selector);
        reputation.stake(HANDLE, 100 ether);
        vm.stopPrank();
    }

    function test_stake_createsPosition() public {
        _stake(alice, HANDLE, 100 ether);
        assertEq(reputation.assetsOf(HANDLE, alice), 100 ether);
        assertEq(token.balanceOf(address(reputation)), 100 ether);
    }

    function test_stake_onePositionPerNullifier() public {
        _stake(alice, HANDLE, 100 ether);
        vm.startPrank(alice);
        token.approve(address(reputation), 50 ether);
        vm.expectRevert(ReputationStake.OnePositionPerNullifier.selector);
        reputation.stake(HANDLE2, 50 ether);
        vm.stopPrank();
    }

    function test_unstake_returnsStake() public {
        _stake(alice, HANDLE, 100 ether);
        vm.prank(alice);
        reputation.unstake(HANDLE, 100 ether);
        assertEq(token.balanceOf(alice), 1000 ether); // back to original
        assertEq(reputation.assetsOf(HANDLE, alice), 0);
    }

    function test_unstake_insufficientShares_reverts() public {
        _stake(alice, HANDLE, 100 ether);
        vm.expectRevert(ReputationStake.InsufficientShares.selector);
        vm.prank(alice);
        reputation.unstake(HANDLE, 200 ether);
    }

    // ------------------------------------------------------------- fee share

    function test_accrueFee_raisesSharePrice() public {
        _stake(alice, HANDLE, 100 ether);
        vm.prank(feeSource);
        token.approve(address(reputation), 100 ether);
        vm.prank(feeSource);
        reputation.accrueFee(HANDLE, 100 ether);

        assertEq(reputation.assetsOf(HANDLE, alice), 200 ether); // 100 stake + 100 fee
    }

    function test_accrueFee_unauthorized_reverts() public {
        vm.expectRevert();
        reputation.accrueFee(HANDLE, 100 ether);
    }

    // ------------------------------------------------------------- slashing

    function test_slash_reducesProportionallyAndPaysBeneficiary() public {
        _stake(alice, HANDLE, 100 ether);
        _stake(bob, HANDLE, 100 ether);

        address beneficiary = address(0xBEEF);
        vm.prank(resolver);
        reputation.slash(HANDLE, 100 ether, beneficiary); // slash half of 200

        assertEq(reputation.assetsOf(HANDLE, alice), 50 ether);
        assertEq(reputation.assetsOf(HANDLE, bob), 50 ether);
        assertEq(token.balanceOf(beneficiary), 100 ether);
    }

    function test_slash_unauthorized_reverts() public {
        _stake(alice, HANDLE, 100 ether);
        vm.expectRevert();
        reputation.slash(HANDLE, 10 ether, address(0xBEEF));
    }

    function test_slash_exceedsStake_reverts() public {
        _stake(alice, HANDLE, 100 ether);
        vm.prank(resolver);
        vm.expectRevert(ReputationStake.BadSlash.selector);
        reputation.slash(HANDLE, 200 ether, address(0xBEEF));
    }

    // ------------------------------------------------------------- conservation

    function test_fullLifecycle_conserves() public {
        _stake(alice, HANDLE, 100 ether);
        _stake(bob, HANDLE, 100 ether);

        vm.prank(feeSource);
        token.approve(address(reputation), 100 ether);
        vm.prank(feeSource);
        reputation.accrueFee(HANDLE, 100 ether); // totalAssets -> 300

        address beneficiary = address(0xBEEF);
        vm.prank(resolver);
        reputation.slash(HANDLE, 100 ether, beneficiary); // totalAssets -> 200

        // pool accounting == token balance
        (uint256 totalAssets,,) = reputation.pools(HANDLE);
        assertEq(totalAssets, 200 ether);
        assertEq(token.balanceOf(address(reputation)), 200 ether);

        // alice + bob each hold half of the remaining 200
        assertEq(reputation.assetsOf(HANDLE, alice), 100 ether);
        assertEq(reputation.assetsOf(HANDLE, bob), 100 ether);

        // full unwind: alice + bob withdraw their 100 each + beneficiary kept 100
        vm.prank(alice);
        reputation.unstake(HANDLE, 100 ether);
        vm.prank(bob);
        reputation.unstake(HANDLE, 100 ether);

        assertEq(token.balanceOf(alice), 1000 ether); // 1000 - 100 + 100
        assertEq(token.balanceOf(bob), 1000 ether);
        assertEq(token.balanceOf(address(reputation)), 0);
    }

    function test_emergencyWithdraw_returnsProRata() public {
        _stake(alice, HANDLE, 100 ether);
        _stake(bob, HANDLE, 100 ether);

        // Add some fees to increase totalAssets
        vm.prank(feeSource);
        token.approve(address(reputation), 50 ether);
        vm.prank(feeSource);
        reputation.accrueFee(HANDLE, 50 ether); // totalAssets -> 250

        // Alice emergency withdraws her pro-rata share (100/200 * 250 = 125)
        vm.prank(alice);
        reputation.emergencyWithdraw(HANDLE);

        assertEq(token.balanceOf(alice), 1025 ether); // 1000 - 100 + 125
        assertEq(reputation.assetsOf(HANDLE, alice), 0);
        assertEq(reputation.assetsOf(HANDLE, bob), 125 ether); // Bob still has his share
    }

    function test_emergencyWithdraw_noShares_reverts() public {
        vm.prank(alice);
        vm.expectRevert(ReputationStake.InsufficientShares.selector);
        reputation.emergencyWithdraw(HANDLE);
    }
}
