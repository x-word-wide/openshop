// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CountryBadge} from "../src/CountryBadge.sol";
import {IEAS} from "../src/interfaces/IEAS.sol";
import {MockEAS} from "./mocks/MockEAS.sol";

contract CountryBadgeTest is Test {
    CountryBadge internal badge;
    MockEAS internal eas;

    address internal verifier = address(this);
    address internal user = address(0xA11CE);
    bytes32 internal constant SCHEMA = keccak256("CountryBadge");

    function setUp() public {
        eas = new MockEAS();
        badge = new CountryBadge(IEAS(address(eas)), SCHEMA);
        badge.grantRole(badge.VERIFIER_ROLE(), verifier);
    }

    function test_attest_setsBadge() public {
        badge.attest(user, bytes2("NG"));
        assertTrue(badge.hasBadge(user, bytes2("NG")));
        assertFalse(badge.hasBadge(user, bytes2("GH")));
        assertTrue(badge.badgeUid(user) != bytes32(0));
    }

    function test_attest_onlyVerifier() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        badge.attest(user, bytes2("NG"));
    }

    function test_attest_zeroCountry_reverts() public {
        vm.expectRevert("zero country");
        badge.attest(user, bytes2(0));
    }
}
