// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StakeAMM} from "../src/StakeAMM.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

contract StakeAMMTest is Test {
    StakeAMM internal amm;
    MockERC20 internal collateral;

    address internal lp = address(0xA11CE);
    address internal trader = address(0xB0B);
    address internal trader2 = address(0xC0FFEE);

    function setUp() public {
        collateral = new MockERC20();
        amm = new StakeAMM(collateral, 200); // 2% taker fee
        collateral.mint(lp, 1000 ether);
        collateral.mint(trader, 1000 ether);
        collateral.mint(trader2, 1000 ether);

        vm.startPrank(lp);
        collateral.approve(address(amm), 100 ether);
        amm.addLiquidity(100 ether);
        vm.stopPrank();
    }

    function _buy(address taker, bool direction, uint256 amount) internal returns (uint256 shares) {
        vm.startPrank(taker);
        collateral.approve(address(amm), amount);
        shares = amm.buy(direction, amount);
        vm.stopPrank();
    }

    function test_addLiquidity_seedsReserves() public view {
        assertEq(amm.yesReserve(), 100 ether);
        assertEq(amm.noReserve(), 100 ether);
        assertEq(amm.yesPriceBps(), 5000); // 50/50
    }

    function test_buy_50_50_givesApprox2x() public {
        // 50/50 pool: 10 collateral should buy ~19 YES shares (2x minus fee)
        uint256 shares = _buy(trader, true, 10 ether);
        assertGt(shares, 18 ether);
        assertLt(shares, 20 ether);
    }

    function test_buy_movesPrice() public {
        _buy(trader, true, 50 ether); // heavy YES buying
        assertGt(amm.yesPriceBps(), 5000); // YES got more expensive
        assertEq(amm.noReserve(), 150 ether); // 100 + 50 trader NO
    }

    function test_takerFee_accrues() public {
        _buy(trader, true, 10 ether);
        assertGt(amm.totalFeeShares(), 0);
    }

    function test_conservation_collateralHeld() public {
        // LP 100 + trader 10 = 110 collateral held by the AMM
        _buy(trader, true, 10 ether);
        assertEq(collateral.balanceOf(address(amm)), 110 ether);
    }

    function test_buy_requiresAmount() public {
        vm.startPrank(trader);
        vm.expectRevert(StakeAMM.ZeroAmount.selector);
        amm.buy(true, 0);
        vm.stopPrank();
    }

    function test_takerFee_capEnforced() public {
        vm.expectRevert(StakeAMM.BadFee.selector);
        amm.setTakerFeeBps(10_000); // > 50%
    }

    function test_buyNo_givesShares() public {
        uint256 shares = _buy(trader2, false, 10 ether);
        assertGt(shares, 18 ether);
        assertLt(shares, 20 ether);
    }
}
