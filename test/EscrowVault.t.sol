// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EscrowVault, IEscrowVault} from "../src/EscrowVault.sol";
import {MockOptimisticOracleV3} from "./mocks/MockOptimisticOracleV3.sol";

/// @dev mirrors the production event so `expectEmit` checks the exact shape. 
event RefundClaimed(bytes32 indexed agreementId, address indexed buyer, uint256 amount);
import {MockERC20} from "./mocks/MockERC20.sol";

/// @notice Tests for the production EscrowVault reference implementation.
/// Covers the v1 build spec (§4.32): credit funding, fee carve-out, claim-gated
/// milestone release, proof hashing, auto-release, dispute single-resolution, and the
/// conservation invariant.
contract EscrowVaultTest is Test {
    EscrowVault internal vault;

    address internal constant BUYER = address(0xA11CE);
    address internal constant SELLER = address(0xB0B);
    bytes32 internal constant RECEIPT = keccak256("receipt-1");

    function setUp() public {
        vault = new EscrowVault(address(this)); // address(this) = admin
    }

    function _milestone(uint256 amount, bytes32 proofHash)
        internal
        pure
        returns (IEscrowVault.Milestone memory m)
    {
        m = IEscrowVault.Milestone({amount: amount, dueDateHash: bytes32(0), proofHash: proofHash, released: false});
    }

    function _createSingle(uint256 amount, uint256 feeBps, uint256 window)
        internal
        returns (bytes32 id)
    {
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = _milestone(amount, bytes32(0));
        vm.prank(BUYER);
        id = vault.createAgreement(BUYER, SELLER, ms, feeBps, window, bytes32(0));
    }

    // ---- fee model + conservation ----

    function test_feeCarveOut() public {
        // amount=9900, feeBps=100 -> fee=100, funded=10000 (exact 1% carve-out)
        bytes32 id = _createSingle(9900, 100, 7 days);
        assertEq(vault.totalMilestoneOf(id), 9900);
        assertEq(vault.feeOf(id), 100);
        assertEq(vault.fundedAmountOf(id), 10000);
    }

    function testFuzz_conservationInvariant(uint256 amount, uint256 feeBps) public {
        amount = bound(amount, 1, 1_000_000 ether);
        feeBps = bound(feeBps, 1, 9000);
        bytes32 id = _createSingle(amount, feeBps, 7 days);
        uint256 expectedFee = (amount * feeBps) / (10000 - feeBps);
        assertEq(vault.totalMilestoneOf(id), amount);
        assertEq(vault.feeOf(id), expectedFee);
        assertEq(vault.fundedAmountOf(id), amount + expectedFee);
        assertEq(vault.totalMilestoneOf(id) + vault.feeOf(id), vault.fundedAmountOf(id));
    }

    // ---- fund ----

    function test_creditFundsAndSetsTimer() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        uint256 t0 = block.timestamp;
        vault.credit(id, RECEIPT); // admin holds RECEIPT_MIRROR_ROLE
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.FUNDED));
        assertEq(vault.autoReleaseAtOf(id), t0 + 7 days);
    }

    function test_noDoubleCredit() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.expectRevert("receipt replayed");
        vault.credit(id, RECEIPT);
    }

    function test_creditOnlyReceiptMirror() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        vault.credit(id, RECEIPT);
    }

    // ---- release ----

    function test_approveMilestoneSettles() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.prank(BUYER);
        vault.approveMilestone(id, 0, "");
        assertEq(vault.releasedAmountOf(id), 9900);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
    }

    function test_approveOnlyBuyer() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.prank(address(0xDEAD));
        vm.expectRevert("not buyer");
        vault.approveMilestone(id, 0, "");
    }

    function test_noDoubleMilestoneRelease() public {
        // Two milestones so the agreement stays FUNDED after releasing seq 0 —
        // exercising the "already released" guard on the same milestone.
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](2);
        ms[0] = _milestone(5000, bytes32(0));
        ms[1] = _milestone(4900, bytes32(0));
        vm.prank(BUYER);
        bytes32 id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));
        vault.credit(id, RECEIPT);

        vm.prank(BUYER);
        vault.approveMilestone(id, 0, "");
        vm.prank(BUYER);
        vm.expectRevert("already released");
        vault.approveMilestone(id, 0, "");
    }

    function test_proofHashEnforced() public {
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = _milestone(9900, keccak256("secret"));
        vm.prank(BUYER);
        bytes32 id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));
        vault.credit(id, RECEIPT);

        vm.prank(BUYER);
        vm.expectRevert("proof mismatch");
        vault.approveMilestone(id, 0, "wrong");

        vm.prank(BUYER);
        vault.approveMilestone(id, 0, "secret");
        assertEq(vault.releasedAmountOf(id), 9900);
    }

    function test_multiMilestonePartialRelease() public {
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](2);
        ms[0] = _milestone(5000, bytes32(0));
        ms[1] = _milestone(4900, bytes32(0));
        vm.prank(BUYER);
        bytes32 id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));
        vault.credit(id, RECEIPT);

        vm.prank(BUYER);
        vault.approveMilestone(id, 0, "");
        assertEq(vault.releasedAmountOf(id), 5000);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.FUNDED)); // partial

        vm.prank(BUYER);
        vault.approveMilestone(id, 1, "");
        assertEq(vault.releasedAmountOf(id), 9900);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
    }

    // ---- auto-release ----

    function test_autoReleaseAfterWindow() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.warp(block.timestamp + 7 days + 1);
        vault.autoReleaseAfterWindow(id, 0); // anyone (keeper)
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
    }

    function test_noAutoReleaseBeforeWindow() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.expectRevert("window not passed");
        vault.autoReleaseAfterWindow(id, 0);
    }

    // ---- dispute ----

    function test_disputeSingleResolution() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        vault.setUmaOracle(address(oov3));

        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.prank(BUYER);
        vault.raiseDispute(id);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.DISPUTED));

        // direct resolution path (gated to the oracle address)
        vm.prank(address(oov3));
        vault.resolveDispute(id, true);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.REFUNDED));

        vm.prank(address(oov3));
        vm.expectRevert("not disputed");
        vault.resolveDispute(id, false); // second resolution reverts (I6 single winner)
    }

    function test_noReleaseWhileDisputed() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.prank(SELLER);
        vault.raiseDispute(id);
        vm.prank(BUYER);
        vm.expectRevert("not funded");
        vault.approveMilestone(id, 0, "");
    }

    function test_onlyOracleCanResolve() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.prank(BUYER);
        vault.raiseDispute(id);
        vm.prank(address(0xDEAD));
        vm.expectRevert("not oracle");
        vault.resolveDispute(id, true); // no admin discretion — only the oracle resolves
    }

    function test_umaAssertionFlow() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        vault.setUmaOracle(address(oov3));

        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);

        vm.prank(BUYER);
        bytes32 assertionId = vault.raiseDispute(id); // mints the UMA assertion
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.DISPUTED));

        // OOv3 resolves → assertionResolvedCallback → REFUNDED (buyer wins)
        oov3.settle(address(vault), assertionId, true);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.REFUNDED));

        // assertion is consumed — a second resolution reverts
        vm.expectRevert("unknown assertion");
        oov3.settle(address(vault), assertionId, false);
    }

    // ------------------------------------------ post-completion disputes + holdback (§4.30)

    function _settle() internal returns (bytes32 id) {
        id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT);
        vm.prank(BUYER);
        vault.approveMilestone(id, 0, "");
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
    }

    function test_settlement_computesHoldback() public {
        bytes32 id = _settle();
        // 5% of 9900 kobo = 495 kobo
        assertEq(vault.holdbackOf(id), 495);
        assertEq(vault.settledAtOf(id), block.timestamp);
    }

    function test_releaseHoldback_afterWindow() public {
        bytes32 id = _settle();
        vm.warp(block.timestamp + 7 days + 1);
        vault.releaseHoldback(id);
        assertTrue(vault.holdbackReleased(id));
    }

    function test_releaseHoldback_beforeWindow_reverts() public {
        bytes32 id = _settle();
        vm.expectRevert("window not passed");
        vault.releaseHoldback(id);
    }

    function test_raisePostCompletionDispute_withinWindow() public {
        bytes32 id = _settle();
        vm.prank(BUYER);
        vault.raisePostCompletionDispute(id);
        assertTrue(vault.postDisputed(id));
        assertEq(vault.postDisputeRaiser(id), BUYER);
    }

    function test_resolvePostCompletionDispute_upholdForfeitsHoldback() public {
        vault.setUmaOracle(address(this));
        bytes32 id = _settle();
        vm.prank(BUYER);
        vault.raisePostCompletionDispute(id);

        vault.resolvePostCompletionDispute(id, 0); // uphold → holdback clawed back
        assertTrue(vault.holdbackForfeited(id));
        assertFalse(vault.postDisputed(id));
    }

    function test_resolvePostCompletionDispute_maliciousSanctions() public {
        vault.setUmaOracle(address(this));
        bytes32 id = _settle();
        vm.prank(BUYER);
        vault.raisePostCompletionDispute(id);

        vault.resolvePostCompletionDispute(id, 1); // malicious → raiser sanctioned
        assertTrue(vault.sanctioned(BUYER));
        assertFalse(vault.holdbackForfeited(id));
    }

    function test_sanctioned_party_cannotCreateDeal() public {
        vault.setUmaOracle(address(this));
        bytes32 id = _settle();
        vm.prank(BUYER);
        vault.raisePostCompletionDispute(id);
        vault.resolvePostCompletionDispute(id, 1); // BUYER sanctioned

        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = _milestone(9900, bytes32(0));
        vm.prank(SELLER);
        vm.expectRevert("sanctioned");
        vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));
    }

    // ------------------------------------------ user dispute bond (§4.30)

    function _raiseWithFee(address raiser, MockERC20 feeToken) internal returns (bytes32 id) {
        id = _settle();
        feeToken.mint(raiser, 50000);
        vm.startPrank(raiser);
        feeToken.approve(address(vault), 50000);
        vault.raisePostCompletionDispute(id);
        vm.stopPrank();
    }

    function test_raiseDispute_locksFee() public {
        MockERC20 feeToken = new MockERC20();
        vault.setDisputeFeeConfig(feeToken, 50000, address(0xFEED));
        bytes32 id = _raiseWithFee(BUYER, feeToken);

        assertEq(feeToken.balanceOf(address(vault)), 50000);
        assertEq(vault.paidDisputeFee(id), 50000);
    }

    function test_resolve_uphold_refundsFee() public {
        MockERC20 feeToken = new MockERC20();
        vault.setUmaOracle(address(this));
        vault.setDisputeFeeConfig(feeToken, 50000, address(0xFEED));
        bytes32 id = _raiseWithFee(BUYER, feeToken);

        vault.resolvePostCompletionDispute(id, 0); // uphold → refund
        assertEq(feeToken.balanceOf(BUYER), 50000);
    }

    function test_resolve_malicious_forfeitsFee() public {
        MockERC20 feeToken = new MockERC20();
        address treasury = address(0xFEED);
        vault.setUmaOracle(address(this));
        vault.setDisputeFeeConfig(feeToken, 50000, treasury);
        bytes32 id = _raiseWithFee(BUYER, feeToken);

        vault.resolvePostCompletionDispute(id, 1); // malicious → forfeit
        assertEq(feeToken.balanceOf(treasury), 50000);
        assertEq(feeToken.balanceOf(BUYER), 0);
    }

    // ---- anti-stuck gap fixes (#1 unfunded TTL sweep, #3 pull-based refund) ----

    function test_cancelUnfunded_afterTtl() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vm.warp(block.timestamp + 31 days);

        vm.prank(BUYER); // either party may sweep; buyer works too (not just creator) 
        vault.cancelUnfunded(id);

        // status stays NONE (zero-value transition) but the slot is swept: sellerHandle released. 
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.NONE));
    }

    function test_cancelUnfunded_beforeTtl_reverts() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vm.warp(block.timestamp + 29 days); // ttl = 30 days default → not yet expired 
        vm.prank(BUYER); // party check passes; TTL must be the reverting guard 
        vm.expectRevert("ttl not passed");
        vault.cancelUnfunded(id);
    }

    function test_cancelUnfunded_onlyParty() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vm.warp(block.timestamp + 31 days);
        vm.prank(address(0xDEAD));
        vm.expectRevert("not party");
        vault.cancelUnfunded(id);
    }

    function test_cancelUnfunded_fundedSlotNotSweepable() public {
        bytes32 id = _createSingle(9900, 100, 7 days);
        vault.credit(id, RECEIPT); // funded — now belongs to release/dispute paths only 
        vm.warp(block.timestamp + 31 days);
        vm.expectRevert("not none");
        vault.cancelUnfunded(id);
    }

    function test_setUnfundedTtl_adminOnly_andZeroDisables() public {
        bytes32 id = _createSingle(9900, 100, 7 days);

        vm.prank(address(0xDEAD)); // non-admin cannot tune it 
        vm.expectRevert();
        vault.setUnfundedTtl(1 days);

        vault.setUnfundedTtl(0); // admin disables expiry entirely 
        vm.warp(block.timestamp + 400 days);
        vm.prank(SELLER); // even a party can't sweep while disabled 
        vm.expectRevert("ttl not passed");
        vault.cancelUnfunded(id);
    }

    function test_refundDueOnBuyerWins_pullBased() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        vault.setUmaOracle(address(oov3));

        bytes32 id = _createSingle(9900, 100, 7 days); // fundedAmount = 10000 (fee 100) 
        vault.credit(id, RECEIPT);

        vm.prank(BUYER);
        bytes32 assertionId = vault.raiseDispute(id);
        oov3.settle(address(vault), assertionId, true); // buyer wins → REFUNDED 

        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.REFUNDED));

        // Gap fix #3: the full funded amount is now claimable by the buyer — pull-based, no off-chain actor needed. 
        assertEq(vault.refundableOf(id), 10_000);

        vm.expectEmit(true, true, false, true);
        emit RefundClaimed(id, BUYER, 10_000);
        vault.claimRefund(id); // anyone may relay; event names the buyer 
        assertEq(vault.refundableOf(id), 0);

        vm.expectRevert("nothing due"); // claim-gated: second claim reverts (no double-pay) 
        vault.claimRefund(id);
    }

    function test_refundDue_partialReleaseOnlyRemainder() public {
        MockOptimisticOracleV3 oov3 = new MockOptimisticOracleV3();
        vault.setUmaOracle(address(oov3));

        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](2);
        ms[0] = _milestone(5000, bytes32(0));
        ms[1] = _milestone(4900, bytes32(0)); // totalMilestone 9900; feeBps 100 → fundedAmount = 9900 + exact carve-out 
        vm.prank(BUYER);
        bytes32 id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));

        uint256 funded = vault.fundedAmountOf(id); // formula-only math: no magic numbers in assertions below 
        assertEq(funded, vault.totalMilestoneOf(id) + vault.feeOf(id)); // conservation by construction 

        vault.credit(id, keccak256("receipt-2"));

        vm.prank(BUYER);
        vault.approveMilestone(id, 0, ""); // release milestone 0 (5k paid out already) 

        vm.prank(BUYER);
        bytes32 assertionId = vault.raiseDispute(id); // still FUNDED (partial release keeps status) — dispute allowed pre-settlement 
        oov3.settle(address(vault), assertionId, true); // buyer wins → REFUNDED 

        // Gap fix #3 math: refundable == fundedAmount − released. Exact kobo, integer arithmetic only. 
        assertEq(vault.refundableOf(id), funded - vault.releasedAmountOf(id));

        vm.prank(BUYER);
        vault.claimRefund(id); // pull it — buyer-only path exercised end-to-end 
        assertEq(vault.refundableOf(id), 0);

        vm.expectRevert("nothing due"); // claim-gated: second claim reverts (no double-pay) 
        vault.claimRefund(id);
    }
}
