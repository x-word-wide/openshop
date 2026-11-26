// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EscrowVaultHarness} from "../mocks/EscrowVaultHarness.sol";

/// @notice Full handler-based invariant harness.
/// Randomly drives the EscrowVaultHarness through create/credit/release/dispute/refund/
/// resolve, then checks conservation after every call. Graceful status checks keep the
/// handler revert-free so `fail_on_revert = true` only trips on real invariant breaks.
contract EscrowVaultHandler {
    EscrowVaultHarness public escrow;
    bytes32[] public ids;

    constructor(EscrowVaultHarness _escrow) {
        escrow = _escrow;
    }

    function createAgreement(uint256 amount, uint256 fee) external returns (bytes32 id) {
        amount = (amount % 1_000_000 ether) + 1;
        fee = fee % amount; // always < amount, so createAgreement never reverts
        address buyer = address(
            uint160(uint256(keccak256(abi.encode(amount, fee, ids.length, block.timestamp))))
        );
        id = escrow.createAgreement(buyer, address(this), amount, fee);
        ids.push(id);
    }

    function credit(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = ids[seed % ids.length];
        if (escrow.statusOf(id) == EscrowVaultHarness.Status.NONE) escrow.credit(id);
    }

    function release(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = ids[seed % ids.length];
        if (escrow.statusOf(id) == EscrowVaultHarness.Status.FUNDED) escrow.release(id);
    }

    function dispute(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = ids[seed % ids.length];
        if (escrow.statusOf(id) == EscrowVaultHarness.Status.FUNDED) escrow.raiseDispute(id);
    }

    function refund(uint256 seed) external {
        if (ids.length == 0) return;
        bytes32 id = ids[seed % ids.length];
        EscrowVaultHarness.Status s = escrow.statusOf(id);
        if (s == EscrowVaultHarness.Status.FUNDED || s == EscrowVaultHarness.Status.DISPUTED) {
            escrow.refund(id);
        }
    }

    function resolve(uint256 seed, bool buyerWins) external {
        if (ids.length == 0) return;
        bytes32 id = ids[seed % ids.length];
        if (escrow.statusOf(id) == EscrowVaultHarness.Status.DISPUTED) {
            escrow.resolveDispute(id, buyerWins);
        }
    }
}

contract EscrowVaultInvariantHarness is Test {
    EscrowVaultHarness internal escrow;
    EscrowVaultHandler internal handler;

    function setUp() public {
        escrow = new EscrowVaultHarness();
        handler = new EscrowVaultHandler(escrow);
        targetContract(address(handler));
    }

    /// The single global invariant: money in == money accounted, always.
    function invariant_conservation() public view {
        assertTrue(escrow.conserved(), "conservation broken");
    }
}
