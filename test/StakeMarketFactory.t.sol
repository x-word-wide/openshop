// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StakeMarketFactory} from "../src/StakeMarketFactory.sol";
import {IConditionalTokens} from "../src/interfaces/IConditionalTokens.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {MockConditionalTokens} from "./mocks/MockConditionalTokens.sol";
import {MockOptimisticOracleV3} from "./mocks/MockOptimisticOracleV3.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

contract StakeMarketFactoryTest is Test {
    StakeMarketFactory internal factory;
    MockConditionalTokens internal ctf;
    MockERC20 internal collateral;
    KYCRegistry internal kyc;

    address internal subject = address(0xB0B); // the shop being bet on
    address internal alice = address(0xA11CE);
    address internal carol = address(0xCA401);

    bytes32 internal marketId;
    bytes32 internal conditionId;

    function setUp() public {
        ctf = new MockConditionalTokens();
        collateral = new MockERC20();
        kyc = new KYCRegistry(address(this)); // verifier = this
        factory = new StakeMarketFactory(IConditionalTokens(address(ctf)), collateral, kyc);
        factory.grantRole(factory.RESOLVER_ROLE(), address(this));
        factory.setPositionCap(1000 ether);

        _kyc(subject, keccak256("subject-nullifier"));
        _kyc(alice, keccak256("alice-nullifier"));
        _kyc(carol, keccak256("carol-nullifier"));
        collateral.mint(alice, 1000 ether);
        collateral.mint(carol, 1000 ether);
        collateral.mint(subject, 1000 ether);

        marketId = factory.createMarket(subject, keccak256("shop_a"), 0, 90, block.timestamp + 7 days, block.timestamp + 8 days, 0);
        conditionId = factory.getMarket(marketId).conditionId;
    }

    function _kyc(address account, bytes32 nullifier) internal {
        kyc.setKyc(nullifier, 2, bytes2("NG"));
        kyc.linkAccount(account, nullifier);
    }

    function _take(address taker, bool direction, uint256 amount) internal {
        vm.startPrank(taker);
        collateral.approve(address(factory), amount);
        factory.takePosition(marketId, direction, amount);
        vm.stopPrank();
    }

    // ------------------------------------------------------------- creation

    function test_createMarket_preparesCondition() public view {
        StakeMarketFactory.Market memory m = factory.getMarket(marketId);
        assertEq(m.subject, subject);
        assertEq(m.conditionId, ctf.getConditionId(address(factory), marketId, 2));
        assertEq(uint256(m.status), uint256(StakeMarketFactory.Status.OPEN));
    }

    // ------------------------------------------------------------- policy

    function test_takePosition_requiresKyc() public {
        vm.startPrank(address(0x9999));
        collateral.mint(address(0x9999), 100 ether);
        collateral.approve(address(factory), 100 ether);
        vm.expectRevert(StakeMarketFactory.KycRequired.selector);
        factory.takePosition(marketId, true, 100 ether);
        vm.stopPrank();
    }

    function test_subjectCannotTakeNo() public {
        vm.startPrank(subject);
        collateral.approve(address(factory), 100 ether);
        vm.expectRevert(StakeMarketFactory.SubjectYesOnly.selector);
        factory.takePosition(marketId, false, 100 ether);
        vm.stopPrank();
    }

    function test_subjectCanTakeYes() public {
        _take(subject, true, 100 ether);
        assertEq(factory.positions(marketId, subject, true), 100 ether);
    }

    function test_takePosition_afterPeriod_reverts() public {
        vm.warp(block.timestamp + 8 days);
        vm.startPrank(alice);
        collateral.approve(address(factory), 100 ether);
        vm.expectRevert(StakeMarketFactory.PeriodEnded.selector);
        factory.takePosition(marketId, true, 100 ether);
        vm.stopPrank();
    }

    function test_capEnforced() public {
        factory.setPositionCap(50 ether);
        vm.startPrank(alice);
        collateral.approve(address(factory), 100 ether);
        vm.expectRevert(StakeMarketFactory.CapExceeded.selector);
        factory.takePosition(marketId, true, 100 ether);
        vm.stopPrank();
    }

    // ------------------------------------------------------------- resolution

    function test_resolve_requiresResolverRole() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        factory.resolveMarket(marketId, true);
    }

    function test_resolve_beforeResolveAfter_reverts() public {
        vm.expectRevert("not yet");
        factory.resolveMarket(marketId, true);
    }

    // ------------------------------------------------------------- full lifecycle

    function test_fullLifecycle_conserves() public {
        _take(alice, true, 100 ether); // alice YES
        _take(carol, false, 100 ether); // carol NO

        vm.warp(block.timestamp + 9 days);
        factory.resolveMarket(marketId, true); // YES wins

        // alice redeems her winning YES tokens directly on the CTF
        uint256[] memory yes = new uint256[](1);
        yes[0] = 1;
        vm.prank(alice);
        ctf.redeemPositions(address(collateral), bytes32(0), conditionId, yes);

        assertEq(collateral.balanceOf(alice), 1000 ether); // back to original (break-even)
        assertEq(factory.getMarket(marketId).totalYes, 100 ether);
        assertEq(factory.getMarket(marketId).totalNo, 100 ether);
    }

    function test_loserGetsNothing() public {
        _take(alice, true, 100 ether); // alice YES (loses when NO wins)
        _take(carol, false, 100 ether); // carol NO

        vm.warp(block.timestamp + 9 days);
        factory.resolveMarket(marketId, false); // NO wins

        uint256[] memory no = new uint256[](1);
        no[0] = 2;
        vm.prank(carol);
        ctf.redeemPositions(address(collateral), bytes32(0), conditionId, no);

        assertEq(collateral.balanceOf(carol), 1000 ether); // carol break-even
        assertEq(collateral.balanceOf(alice), 900 ether); // alice lost her 100
    }

    // --------------------------------------------------- blind commit-reveal (§4.7)

    bytes32 internal constant SALT = keccak256("salt");

    function _commit(address committer, bool direction, uint256 amount) internal {
        bytes32 nullifier = kyc.accountNullifier(committer);
        bytes32 hash = factory.commitmentHash(marketId, direction, amount, SALT, nullifier);
        vm.startPrank(committer);
        collateral.approve(address(factory), amount);
        factory.commit(marketId, amount, hash);
        vm.stopPrank();
    }

    function test_commit_locksCollateral() public {
        _commit(alice, true, 100 ether);
        assertEq(collateral.balanceOf(address(factory)), 100 ether);
        assertEq(factory.totalUnrevealed(marketId), 100 ether);
    }

    function test_reveal_verifiesCommitment() public {
        _commit(alice, true, 100 ether);

        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(alice);
        factory.reveal(marketId, true, SALT); // correct direction + salt

        assertEq(factory.positions(marketId, alice, true), 100 ether);
        assertEq(factory.totalUnrevealed(marketId), 0);
    }

    function test_reveal_wrongSalt_reverts() public {
        _commit(alice, true, 100 ether);

        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(alice);
        vm.expectRevert("bad reveal");
        factory.reveal(marketId, true, keccak256("wrong"));
    }

    function test_reveal_bindsDirection() public {
        _commit(alice, true, 100 ether); // committed to YES

        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(alice);
        vm.expectRevert("bad reveal");
        factory.reveal(marketId, false, SALT); // try to flip to NO
    }

    function test_reveal_beforeWindow_reverts() public {
        _commit(alice, true, 100 ether);
        vm.prank(alice);
        vm.expectRevert("reveal window");
        factory.reveal(marketId, true, SALT); // still before periodEnd
    }

    function test_subjectCannotRevealNo() public {
        _commit(subject, false, 100 ether); // subject commits (hash binds NO)
        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(subject);
        vm.expectRevert(StakeMarketFactory.SubjectYesOnly.selector);
        factory.reveal(marketId, false, SALT);
    }

    function test_unrevealed_forfeitsToTreasury() public {
        _commit(alice, true, 100 ether); // never reveals

        vm.warp(block.timestamp + 9 days);
        factory.resolveMarket(marketId, true);

        assertEq(collateral.balanceOf(factory.treasury()), 100 ether);
        assertEq(factory.totalUnrevealed(marketId), 0);
    }

    // --------------------------------------------------- UMA assertion resolution

    function test_umaAssertionFlow_holds() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        factory.setUmaOracle(address(oov3));

        _take(alice, true, 100 ether);

        vm.warp(block.timestamp + 9 days);
        bytes32 assertionId = factory.assertMarketOutcome(marketId, true); // claims YES wins
        assertEq(factory.assertionToMarket(assertionId), marketId);

        oov3.settle(address(factory), assertionId, true); // assertion held -> YES
        assertEq(uint256(factory.statusOf(marketId)), uint256(StakeMarketFactory.Status.RESOLVED));
        assertTrue(factory.getMarket(marketId).outcome);
    }

    function test_umaAssertionFlow_flipsOnFalse() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        factory.setUmaOracle(address(oov3));

        _take(alice, true, 100 ether);

        vm.warp(block.timestamp + 9 days);
        bytes32 assertionId = factory.assertMarketOutcome(marketId, true); // claims YES

        oov3.settle(address(factory), assertionId, false); // assertion rejected -> NO
        assertFalse(factory.getMarket(marketId).outcome);
    }

    function test_assertionCallback_onlyOracle() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        factory.setUmaOracle(address(oov3));

        vm.warp(block.timestamp + 9 days);
        bytes32 assertionId = factory.assertMarketOutcome(marketId, true);

        vm.expectRevert("not oracle");
        factory.assertionResolvedCallback(assertionId, true); // called by non-oracle
    }

    // --------------------------------------------------- creator bond (§4.7)

    function _createWithBond(address creator, uint256 bond) internal returns (bytes32 id) {
        vm.startPrank(creator);
        collateral.approve(address(factory), bond);
        id = factory.createMarket(subject, keccak256("shop_b"), 0, 90, block.timestamp + 7 days, block.timestamp + 8 days, bond);
        vm.stopPrank();
    }

    function test_createMarket_withBond_locksBond() public {
        bytes32 id = _createWithBond(subject, 50 ether);
        assertEq(factory.getMarket(id).bond, 50 ether);
        assertEq(factory.getMarket(id).creator, subject);
        assertEq(collateral.balanceOf(address(factory)), 50 ether);
    }

    function test_resolve_refundsBond() public {
        bytes32 id = _createWithBond(subject, 50 ether);

        vm.warp(block.timestamp + 9 days);
        factory.resolveMarket(id, true);

        assertEq(collateral.balanceOf(subject), 1000 ether); // 1000 - 50 bond + 50 refund
    }

    function test_slashBond_paysBeneficiary() public {
        bytes32 id = _createWithBond(subject, 50 ether);

        address beneficiary = address(0xBEEF);
        factory.slashBond(id, beneficiary);
        assertEq(collateral.balanceOf(beneficiary), 50 ether);

        vm.warp(block.timestamp + 9 days);
        factory.resolveMarket(id, true);
        assertEq(collateral.balanceOf(subject), 950 ether); // bond was slashed, not refunded
    }
}
