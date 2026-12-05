// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StakeTradePolicy} from "../src/StakeTradePolicy.sol";

contract StakeTradePolicyTest is Test {
    StakeTradePolicy internal policy;

    address internal subject = address(0xB0B);
    address internal trader = address(0xA11CE);
    bytes32 internal constant MKT = keccak256("market-1");

    function setUp() public {
        policy = new StakeTradePolicy();
        policy.configureMarket(MKT, subject, 100 ether); // cap 100, subject
    }

    function test_capFollowsToken() public {
        policy.recordPosition(MKT, trader, 90 ether);
        assertTrue(policy.canTrade(MKT, trader, true, 10 ether, block.timestamp + 1 days));
        // 90 + 20 = 110 > 100 cap -> rejected
        assertFalse(policy.canTrade(MKT, trader, true, 20 ether, block.timestamp + 1 days));
    }

    function test_subjectYesOnly() public {
        policy.recordPosition(MKT, trader, 1000 ether); // other volume first
        assertTrue(policy.canTrade(MKT, subject, true, 1 ether, block.timestamp + 1 days));
        assertFalse(policy.canTrade(MKT, subject, false, 1 ether, block.timestamp + 1 days)); // subject cannot take NO
    }

    function test_subjectFivePercentCap() public {
        policy.recordPosition(MKT, trader, 1000 ether); // total volume 1000
        // 5% of 1000 = 50; subject buying 60 > 50 -> rejected
        assertFalse(policy.canTrade(MKT, subject, true, 60 ether, block.timestamp + 1 days));
        assertTrue(policy.canTrade(MKT, subject, true, 50 ether, block.timestamp + 1 days));
    }

    function test_noTradeAfterPeriodEnd() public {
        assertFalse(policy.canTrade(MKT, trader, true, 1 ether, block.timestamp)); // at periodEnd
        assertFalse(policy.canTrade(MKT, trader, true, 1 ether, block.timestamp - 1)); // past
    }

    function test_banned_cannotTradeOrRedeem() public {
        policy.setBanned(trader, true);
        assertFalse(policy.canTrade(MKT, trader, true, 1 ether, block.timestamp + 1 days));
        assertFalse(policy.canRedeem(MKT, trader));
    }

    function test_redemptionBackstop_overCap() public {
        policy.recordPosition(MKT, trader, 150 ether); // over the 100 cap
        assertFalse(policy.canRedeem(MKT, trader));

        policy.recordPosition(MKT, address(0x5EED), 90 ether);
        assertTrue(policy.canRedeem(MKT, address(0x5EED))); // within cap
    }
}
