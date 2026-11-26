// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EscrowVaultHarness} from "../mocks/EscrowVaultHarness.sol";

/// @notice Phase 0 invariant port — BuyChat escrow semantics → Foundry.
/// Invariant IDs map to the Phase-0 plan §3:
///   I1 double-release prevention
///   I2 fee/amount conservation
///   I3 no release while disputed
///   I5 optimistic-lock version bump
///   I6 dispute resolution single winner
///   I7 replay idempotency
contract EscrowVaultInvariants is Test {
    EscrowVaultHarness internal escrow;

    address internal constant BUYER = address(0xA11CE);
    address internal constant SELLER = address(0xB0B);

    uint256 internal constant MAX_AMOUNT = 1_000_000 ether;

    function setUp() public {
        escrow = new EscrowVaultHarness();
    }

    function _createAndFund(uint256 amount, uint256 fee) internal returns (bytes32 id) {
        id = escrow.createAgreement(BUYER, SELLER, amount, fee);
        escrow.credit(id);
    }

    /// I1 — a second release reverts (BuyChat `count===0` abort).
    function test_noDoubleRelease(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.release(id);
        vm.expectRevert("release: not funded");
        escrow.release(id);
    }

    /// I3 — cannot release while disputed.
    function test_noReleaseWhileDisputed(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.raiseDispute(id);
        vm.expectRevert("release: not funded");
        escrow.release(id);
    }

    /// I5 — release bumps the optimistic-lock version.
    function test_releaseBumpsVersion(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        assertEq(escrow.versionOf(id), 0);
        escrow.release(id);
        assertEq(escrow.versionOf(id), 1);
    }

    /// I2 — conservation holds after release (seller gets amount-fee, fee to protocol).
    function test_conservation_afterRelease(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.release(id);
        assertTrue(escrow.conserved());
        assertEq(escrow.totalSellerPaid(), amount - fee);
        assertEq(escrow.totalFee(), fee);
    }

    /// I2 — conservation holds after refund (full amount returns to buyer).
    function test_conservation_afterRefund(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.refund(id);
        assertTrue(escrow.conserved());
        assertEq(escrow.totalRefunded(), amount);
    }

    /// I2 — disputed funds stay locked, conservation still holds.
    function test_conservation_whileDisputed(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.raiseDispute(id);
        assertTrue(escrow.conserved());
        assertEq(escrow.held(), amount); // frozen, not moved
    }

    /// I6 — dispute resolves once (single winner); second resolution reverts.
    function test_disputeSingleResolution(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.raiseDispute(id);
        escrow.resolveDispute(id, true); // buyer wins
        assertTrue(escrow.conserved());
        assertEq(escrow.totalRefunded(), amount);
        vm.expectRevert("resolve: not disputed");
        escrow.resolveDispute(id, false); // second resolution reverts
    }

    /// I6 — seller wins: fee carve-out + conservation hold.
    function test_disputeSellerWins(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        escrow.raiseDispute(id);
        escrow.resolveDispute(id, false); // seller wins
        assertTrue(escrow.conserved());
        assertEq(escrow.totalSellerPaid(), amount - fee);
        assertEq(escrow.totalFee(), fee);
    }

    /// I7 — replaying credit on a funded agreement reverts (no double fund).
    function test_noDoubleCredit(uint256 amount, uint256 fee) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);
        vm.expectRevert("credit: not none");
        escrow.credit(id);
    }

    /// I1 + I7 — a deterministic post-fund mutation never breaks conservation.
    function testFuzz_conservation_underMutations(
        uint256 amount,
        uint256 fee,
        uint256 actionSeed
    ) public {
        amount = bound(amount, 1, MAX_AMOUNT);
        fee = bound(fee, 0, amount - 1);
        bytes32 id = _createAndFund(amount, fee);

        uint256 action = actionSeed % 4; // 0=release, 1=dispute, 2=refund, 3=dispute+resolve
        if (action == 0) {
            escrow.release(id);
        } else if (action == 1) {
            escrow.raiseDispute(id);
        } else if (action == 2) {
            escrow.refund(id);
        } else {
            escrow.raiseDispute(id);
            escrow.resolveDispute(id, actionSeed % 2 == 0);
        }

        assertTrue(escrow.conserved(), "conservation broken");
    }
}
