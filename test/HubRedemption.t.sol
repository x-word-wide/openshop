// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {HubRedemption} from "../src/HubRedemption.sol";

contract HubRedemptionTest is Test {
    HubRedemption internal hr;

    address internal constant HUB = address(0xB0B);
    bytes32 internal constant SECRET = keccak256("hub-secret");
    bytes32 internal constant QR = keccak256("qr-token");

    function setUp() public {
        hr = new HubRedemption(address(this));
        hr.setHubSecret(SECRET);
        hr.grantRole(hr.HUB_ROLE(), HUB);
    }

    function _commit(uint256 pin, uint256 nonce) internal returns (bytes32 commit, uint256 expiry) {
        commit = keccak256(abi.encodePacked(pin, SECRET, nonce));
        expiry = block.timestamp + 1 days;
        hr.commitRedemption(QR, commit, nonce, expiry);
    }

    function test_redeemWithCorrectPin() public {
        uint256 pin = 123456;
        _commit(pin, 1);
        vm.prank(HUB);
        hr.redeem(QR, pin);
        assertTrue(hr.isRedeemed(QR));
    }

    function test_redeemWithWrongPin() public {
        uint256 pin = 123456;
        _commit(pin, 1);
        vm.prank(HUB);
        hr.redeem(QR, 999999); // wrong pin
        assertFalse(hr.isRedeemed(QR));
        assertEq(hr.attemptsOf(QR), 1);
    }

    function test_locksAfterThreeAttempts() public {
        uint256 pin = 123456;
        _commit(pin, 1);
        for (uint8 i = 0; i < 3; i++) {
            vm.prank(HUB);
            hr.redeem(QR, 999999); // wrong pin each time
        }
        assertEq(hr.attemptsOf(QR), 3);
        vm.prank(HUB);
        vm.expectRevert("locked");
        hr.redeem(QR, pin); // even the correct pin is now locked out
    }

    function test_noDoubleRedeem() public {
        uint256 pin = 123456;
        _commit(pin, 1);
        vm.prank(HUB);
        hr.redeem(QR, pin);
        vm.prank(HUB);
        vm.expectRevert("already redeemed");
        hr.redeem(QR, pin);
    }

    function test_expiry() public {
        uint256 pin = 123456;
        _commit(pin, 1);
        vm.warp(block.timestamp + 2 days);
        vm.prank(HUB);
        vm.expectRevert("expired");
        hr.redeem(QR, pin);
    }

    function test_onlyHubCanRedeem() public {
        uint256 pin = 123456;
        _commit(pin, 1);
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        hr.redeem(QR, pin);
    }
}
