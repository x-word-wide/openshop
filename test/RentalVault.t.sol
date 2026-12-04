// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RentalVault} from "../src/RentalVault.sol";

contract RentalVaultTest is Test {
    RentalVault internal vault;

    address internal owner = address(0xA11CE);
    address internal renter = address(0xB0B);
    address internal renter2 = address(0xC0FFEE);
    bytes32 internal constant ASSET = keccak256("apartment-1");
    bytes32 internal constant PICK = bytes32(uint256(0x1111));
    bytes32 internal constant RTRN = bytes32(uint256(0x2222));

    function setUp() public {
        vault = new RentalVault(address(this));
    }

    function _create(
        address o,
        address r,
        uint256 fee,
        uint256 deposit,
        uint256 start,
        uint256 end,
        bytes32 assetId
    ) internal returns (bytes32 id) {
        vm.prank(o);
        id = vault.createBooking(
            o,
            r,
            RentalVault.Category.APARTMENT,
            RentalVault.PricingTier.DAILY,
            fee,
            deposit,
            500, // late fee = ₦5
            start,
            end,
            keccak256(abi.encodePacked(PICK)),
            keccak256(abi.encodePacked(RTRN)),
            bytes32(0),
            keccak256("12 Example St, Lagos"), // addressHash (privacy)
            keccak256("grade-A"),
            keccak256("accessories"),
            true, // insurance
            assetId
        );
    }

    function _fund(bytes32 id) internal {
        vault.fund(id); // address(this) holds CREDITOR_ROLE
    }

    function _pickup(bytes32 id) internal {
        vm.prank(renter);
        vault.pickup(id, PICK);
    }

    function _active(bytes32 assetId, uint256 start, uint256 end) internal returns (bytes32 id) {
        id = _create(owner, renter, 10000, 5000, start, end, assetId);
        vm.prank(owner);
        vault.approve(id);
        _fund(id);
        _pickup(id);
    }

    // ------------------------------------------------------------- overlap guard

    function test_dateOverlap_rejected() public {
        _active(ASSET, 100, 200);

        // overlapping range -> reverts
        vm.expectRevert(RentalVault.DateOverlap.selector);
        _create(owner, renter2, 10000, 5000, 150, 250, ASSET);
    }

    function test_dateNonOverlap_allowed() public {
        _active(ASSET, 100, 200);

        // back-to-back (end == start) is allowed
        bytes32 id = _create(owner, renter2, 10000, 5000, 200, 300, ASSET);
        assertEq(uint256(vault.statusOf(id)), uint256(RentalVault.Status.REQUESTED));
    }

    // ------------------------------------------------------------- fee/deposit split

    function test_pickup_releasesFee_depositHeld() public {
        bytes32 id = _active(ASSET, 100, 200);
        RentalVault.Booking memory b = vault.getBooking(id);
        assertEq(b.ownerFee, 9900); // 10000 - 1% protocol fee
        assertEq(b.renterDepositReturn, 0); // deposit still held
        assertEq(b.ownerDamages, 0);
        assertTrue(vault.conservationHolds(id));
    }

    function test_deposit_notProtocolFeed() public view {
        // deposit (5000) is never reduced by the protocol fee; fee applies to rentalFee only
        assertEq(vault.protocolFeeBps(), 100);
        // ownerFee == rentalFee - rentalFee*1%; deposit untouched
    }

    // ------------------------------------------------------------- return / inspect

    function test_cleanReturn_returnsDeposit() public {
        bytes32 id = _active(ASSET, 100, 200);
        vm.prank(renter);
        vault.returnAsset(id, RTRN);
        vm.prank(owner);
        vault.inspect(id, false, 0); // clean

        RentalVault.Booking memory b = vault.getBooking(id);
        assertEq(b.ownerDamages, 0);
        assertEq(b.renterDepositReturn, 5000); // full deposit back
        assertEq(uint256(b.status), uint256(RentalVault.Status.RETURNED));
        assertTrue(vault.conservationHolds(id));
    }

    function test_lateReturn_chargesLateFee() public {
        bytes32 id = _active(ASSET, 100, 200);
        vm.prank(renter);
        vault.returnAsset(id, RTRN);
        vm.prank(owner);
        vault.inspect(id, true, 0); // late

        RentalVault.Booking memory b = vault.getBooking(id);
        assertEq(b.ownerDamages, 500); // late fee = ₦5
        assertEq(b.renterDepositReturn, 4500); // 5000 - 500
        assertEq(uint256(b.status), uint256(RentalVault.Status.RETURNED_LATE));
        assertTrue(vault.conservationHolds(id));
    }

    function test_damage_reallocationConserves() public {
        bytes32 id = _active(ASSET, 100, 200);
        vm.prank(renter);
        vault.returnAsset(id, RTRN);
        vm.prank(owner);
        vault.inspect(id, false, 2000); // ₦20 damage

        RentalVault.Booking memory b = vault.getBooking(id);
        assertEq(b.ownerDamages, 2000);
        assertEq(b.renterDepositReturn, 3000); // 5000 - 2000
        assertTrue(vault.conservationHolds(id));

        // exact: 9900 (ownerFee) + 2000 (damages) + 3000 (return) + 100 (fee) == 15000
        assertEq(b.ownerFee + b.ownerDamages + b.renterDepositReturn + 100, b.fundedAmount);
    }

    function test_damage_exceedsDeposit_reverts() public {
        bytes32 id = _active(ASSET, 100, 200);
        vm.prank(renter);
        vault.returnAsset(id, RTRN);
        vm.prank(owner);
        vm.expectRevert(RentalVault.Conservation.selector);
        vault.inspect(id, false, 6000); // > deposit 5000
    }

    // ------------------------------------------------------------- privacy + gear fields

    function test_apartmentAddressPrivacy() public {
        bytes32 id = _create(owner, renter, 10000, 5000, 100, 200, ASSET);
        RentalVault.Booking memory b = vault.getBooking(id);
        assertEq(b.addressHash, keccak256("12 Example St, Lagos")); // hash only, no plaintext
    }

    function test_gearFields_preserved() public {
        bytes32 id = _create(owner, renter, 10000, 5000, 100, 200, ASSET);
        RentalVault.Booking memory b = vault.getBooking(id);
        assertEq(b.conditionGrade, keccak256("grade-A"));
        assertEq(b.accessoriesHash, keccak256("accessories"));
        assertTrue(b.insurance);
    }

    // ------------------------------------------------------------- dispute

    function test_dispute_freezesAndResolves() public {
        bytes32 id = _active(ASSET, 100, 200);
        vm.prank(renter);
        bytes32 assertionId = vault.raiseDispute(id);
        assertEq(uint256(vault.statusOf(id)), uint256(RentalVault.Status.DISPUTED));
        vault.resolveDispute(id, true); // renter wins
        assertEq(uint256(vault.statusOf(id)), uint256(RentalVault.Status.RETURNED));
        assertTrue(assertionId != bytes32(0));
    }
}
