// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CommissionSplit} from "../src/lib/CommissionSplit.sol";

contract CommissionSplitTest is Test {
    function _c(CommissionSplit.CommissionType t, uint16 rateBps, uint64 expiresAt)
        internal
        pure
        returns (CommissionSplit.Commission memory)
    {
        return CommissionSplit.Commission({
            recipient: address(uint160(rateBps)), // unique recipient per rate (test convenience)
            commissionType: t,
            rateBps: rateBps,
            expiresAt: expiresAt,
            attributionCode: bytes32(0),
            partnershipId: bytes32(0)
        });
    }

    function test_revenueShare_fromSeller() public {
        CommissionSplit.Commission[] memory cs = new CommissionSplit.Commission[](1);
        cs[0] = _c(CommissionSplit.CommissionType.REVENUE_SHARE, 1000, 0); // 10%

        CommissionSplit.Payout memory p = CommissionSplit.compute(10000, 1000, cs, block.timestamp);
        assertEq(p.toSeller, 9000);
        assertEq(p.toProtocol, 1000);
        assertEq(p.totalCommission, 1000);
        assertEq(p.commissionAmounts[0], 1000);
    }

    function test_referral_fromProtocol() public {
        CommissionSplit.Commission[] memory cs = new CommissionSplit.Commission[](1);
        cs[0] = _c(CommissionSplit.CommissionType.REFERRAL, 1000, 0); // 10%

        CommissionSplit.Payout memory p = CommissionSplit.compute(10000, 1000, cs, block.timestamp);
        assertEq(p.toSeller, 10000); // seller untouched
        assertEq(p.toProtocol, 900);
        assertEq(p.totalCommission, 100);
    }

    function test_referral_expired_paysNothing() public {
        CommissionSplit.Commission[] memory cs = new CommissionSplit.Commission[](1);
        cs[0] = _c(CommissionSplit.CommissionType.REFERRAL, 1000, 100); // expiresAt = 100

        CommissionSplit.Payout memory p = CommissionSplit.compute(10000, 1000, cs, 1000); // now = 1000 > 100
        assertEq(p.toProtocol, 1000); // no deduction
        assertEq(p.totalCommission, 0);
    }

    function test_mixed_conservation() public {
        CommissionSplit.Commission[] memory cs = new CommissionSplit.Commission[](3);
        cs[0] = _c(CommissionSplit.CommissionType.REVENUE_SHARE, 500, 0); // 5% of seller
        cs[1] = _c(CommissionSplit.CommissionType.REVENUE_SHARE, 500, 0); // 5% of seller
        cs[2] = _c(CommissionSplit.CommissionType.REFERRAL, 2000, 0); // 20% of protocol

        CommissionSplit.Payout memory p = CommissionSplit.compute(10000, 1000, cs, block.timestamp);
        assertEq(p.toSeller, 9000); // 10000 - 5% - 5%
        assertEq(p.toProtocol, 800); // 1000 - 20%
        assertEq(p.totalCommission, 1200); // 500 + 500 + 200

        // exact conservation
        assertEq(10000 + 1000, p.toSeller + p.toProtocol + p.totalCommission);
    }

    function test_noCommissions() public {
        CommissionSplit.Commission[] memory cs = new CommissionSplit.Commission[](0);
        CommissionSplit.Payout memory p = CommissionSplit.compute(10000, 1000, cs, block.timestamp);
        assertEq(p.toSeller, 10000);
        assertEq(p.toProtocol, 1000);
        assertEq(p.totalCommission, 0);
    }
}
