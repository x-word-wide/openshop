// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice OpenShop rentals (build plan §4.23) — apartments, stays and gear as a
/// deal-kind contract. Ports BuyChat's `rental-booking`/`stay-booking` semantics to a
/// book-entry kobo ledger (kobo integers, no NGN token), mirroring EscrowVault (§4.32).
///
/// Lifecycle: REQUESTED → APPROVED/REJECTED → FUNDED → ACTIVE (pickup) → INSPECTION
/// (return) → RETURNED / RETURNED_LATE / DISPUTED.
///
/// Money conservation (§4.23 item 5, exact kobo):
///   `rentalFee + deposit == ownerFee + ownerDamages + renterDepositReturn + protocolFee`
/// The deposit is never charged a protocol fee; the protocol fee is carved from the
/// rental fee only.
///
/// Privacy: the apartment's exact address is stored only as `addressHash`; it is revealed
/// off-chain after both parties accept. Gear carries `conditionGrade`/`accessoriesHash`
/// (hashed) + an `insurance` flag.
contract RentalVault is AccessControl, ReentrancyGuard {
    uint256 public constant BPS = 10_000;
    bytes32 public constant CREDITOR_ROLE = keccak256("CREDITOR_ROLE");
    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");

    enum Category { APARTMENT, GEAR, OTHER }
    enum PricingTier { DAILY, WEEKLY, MONTHLY }
    enum Status { NONE, REQUESTED, APPROVED, REJECTED, FUNDED, ACTIVE, INSPECTION, RETURNED, RETURNED_LATE, DISPUTED }

    struct Booking {
        address owner;
        address renter;
        Category category;
        PricingTier tier;
        uint256 rentalFee; // kobo
        uint256 depositAmount; // kobo — never protocol-feed
        uint256 lateFee; // kobo — from deposit on late return
        uint256 startDate;
        uint256 endDate;
        bytes32 pickCodeHash; // hashed PICK- code
        bytes32 returnCodeHash; // hashed RTRN- code
        bytes32 termsHash;
        bytes32 addressHash; // apartment address (privacy, §4.23)
        bytes32 conditionGrade; // gear condition grade (hashed)
        bytes32 accessoriesHash; // gear accessories checklist (hashed)
        bool insurance; // gear insurance option
        uint256 fundedAmount; // rentalFee + deposit (book-entry)
        uint256 ownerFee; // released to owner on pickup
        uint256 ownerDamages; // reallocated from deposit on damage/late
        uint256 renterDepositReturn; // deposit returned to renter
        Status status;
        uint8 version;
    }

    mapping(bytes32 => Booking) public bookings;
    mapping(bytes32 => bytes32[]) public assetBookings; // assetId -> booking ids (overlap guard)
    uint256 public protocolFeeBps = 100; // 1% of rental fee
    uint256 private _nonce;

    event BookingCreated(bytes32 indexed bookingId, address indexed owner, address indexed renter, bytes32 assetId);
    event BookingApproved(bytes32 indexed bookingId);
    event BookingRejected(bytes32 indexed bookingId);
    event BookingFunded(bytes32 indexed bookingId, uint256 fundedAmount);
    event PickedUp(bytes32 indexed bookingId);
    event Returned(bytes32 indexed bookingId);
    event Inspected(bytes32 indexed bookingId, uint256 ownerDamages, uint256 renterDepositReturn);
    event Disputed(bytes32 indexed bookingId, bytes32 assertionId);
    event Resolved(bytes32 indexed bookingId, bool renterWins);

    error NotParty();
    error BadState();
    error DateOverlap();
    error BadCode();
    error ZeroAddress();
    error Conservation();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(CREDITOR_ROLE, admin);
        _grantRole(RESOLVER_ROLE, admin);
    }

    function setProtocolFeeBps(uint256 bps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(bps < BPS, "fee >= 100%");
        protocolFeeBps = bps;
    }

    // ------------------------------------------------------------- booking lifecycle

    function createBooking(
        address owner,
        address renter,
        Category category,
        PricingTier tier,
        uint256 rentalFee,
        uint256 depositAmount,
        uint256 lateFee,
        uint256 startDate,
        uint256 endDate,
        bytes32 pickCodeHash,
        bytes32 returnCodeHash,
        bytes32 termsHash,
        bytes32 addressHash,
        bytes32 conditionGrade,
        bytes32 accessoriesHash,
        bool insurance,
        bytes32 assetId
    ) external returns (bytes32 bookingId) {
        if (owner == address(0) || renter == address(0)) revert ZeroAddress();
        require(msg.sender == owner, "not owner");
        require(owner != renter, "same party");
        require(rentalFee > 0 && depositAmount > 0, "zero amount");
        require(endDate > startDate, "bad dates");
        require(lateFee <= depositAmount, "late fee > deposit");
        require(pickCodeHash != bytes32(0) && returnCodeHash != bytes32(0), "zero code");

        // Date/asset overlap guard (§4.23): a new booking must not collide with an
        // active booking on the same asset.
        bytes32[] storage ids = assetBookings[assetId];
        for (uint256 i = 0; i < ids.length; i++) {
            Booking storage existing = bookings[ids[i]];
            if (_isActive(existing.status) && startDate < existing.endDate && endDate > existing.startDate) {
                revert DateOverlap();
            }
        }

        bookingId = keccak256(abi.encodePacked(block.chainid, address(this), ++_nonce));
        Booking storage b = bookings[bookingId];
        b.owner = owner;
        b.renter = renter;
        b.category = category;
        b.tier = tier;
        b.rentalFee = rentalFee;
        b.depositAmount = depositAmount;
        b.lateFee = lateFee;
        b.startDate = startDate;
        b.endDate = endDate;
        b.pickCodeHash = pickCodeHash;
        b.returnCodeHash = returnCodeHash;
        b.termsHash = termsHash;
        b.addressHash = addressHash;
        b.conditionGrade = conditionGrade;
        b.accessoriesHash = accessoriesHash;
        b.insurance = insurance;
        b.status = Status.REQUESTED;

        assetBookings[assetId].push(bookingId);
        emit BookingCreated(bookingId, owner, renter, assetId);
    }

    function approve(bytes32 bookingId) external nonReentrant {
        Booking storage b = bookings[bookingId];
        require(msg.sender == b.owner, "not owner");
        if (b.status != Status.REQUESTED) revert BadState();
        b.status = Status.APPROVED;
        b.version += 1;
        emit BookingApproved(bookingId);
    }

    function reject(bytes32 bookingId) external nonReentrant {
        Booking storage b = bookings[bookingId];
        require(msg.sender == b.owner, "not owner");
        if (b.status != Status.REQUESTED) revert BadState();
        b.status = Status.REJECTED;
        b.version += 1;
        emit BookingRejected(bookingId);
    }

    /// @dev Renter funds rentalFee + deposit (book-entry credit, gated to the creditor).
    function fund(bytes32 bookingId) external nonReentrant {
        Booking storage b = bookings[bookingId];
        if (!hasRole(CREDITOR_ROLE, msg.sender)) revert NotParty();
        if (b.status != Status.APPROVED) revert BadState();
        b.fundedAmount = b.rentalFee + b.depositAmount;
        b.status = Status.FUNDED;
        b.version += 1;
        emit BookingFunded(bookingId, b.fundedAmount);
    }

    /// @dev Pickup: scan the hashed PICK- code → ACTIVE; the rental fee (minus protocol
    /// fee) releases to the owner, the deposit stays held.
    function pickup(bytes32 bookingId, bytes32 pickCode) external nonReentrant {
        Booking storage b = bookings[bookingId];
        if (msg.sender != b.owner && msg.sender != b.renter) revert NotParty();
        if (b.status != Status.FUNDED) revert BadState();
        if (keccak256(abi.encodePacked(pickCode)) != b.pickCodeHash) revert BadCode();

        uint256 fee = (b.rentalFee * protocolFeeBps) / BPS;
        b.ownerFee = b.rentalFee - fee; // protocol fee carved from the rental fee only
        b.status = Status.ACTIVE;
        b.version += 1;
        emit PickedUp(bookingId);
    }

    /// @dev Return: scan the hashed RTRN- code → INSPECTION.
    function returnAsset(bytes32 bookingId, bytes32 returnCode) external nonReentrant {
        Booking storage b = bookings[bookingId];
        if (msg.sender != b.owner && msg.sender != b.renter) revert NotParty();
        if (b.status != Status.ACTIVE) revert BadState();
        if (keccak256(abi.encodePacked(returnCode)) != b.returnCodeHash) revert BadCode();

        b.status = Status.INSPECTION;
        b.version += 1;
        emit Returned(bookingId);
    }

    /// @dev Inspection (§4.23 item 5): `late` deducts the disclosed late fee from the
    /// deposit; `damageAmount` reallocates that much of the deposit to the owner. Clean
    /// return returns the full deposit. Conservation holds exactly.
    function inspect(bytes32 bookingId, bool late, uint256 damageAmount) external nonReentrant {
        Booking storage b = bookings[bookingId];
        require(msg.sender == b.owner, "not owner");
        if (b.status != Status.INSPECTION) revert BadState();

        uint256 ownerDamages = damageAmount;
        if (late) {
            ownerDamages += b.lateFee;
        }
        if (ownerDamages > b.depositAmount) revert Conservation();
        b.ownerDamages = ownerDamages;
        b.renterDepositReturn = b.depositAmount - ownerDamages;
        b.status = late ? Status.RETURNED_LATE : Status.RETURNED;
        b.version += 1;

        // conservation: rentalFee + deposit == ownerFee + ownerDamages + renterDepositReturn + protocolFee
        uint256 protocolFee = (b.rentalFee * protocolFeeBps) / BPS;
        if (b.ownerFee + b.ownerDamages + b.renterDepositReturn + protocolFee != b.fundedAmount) revert Conservation();

        emit Inspected(bookingId, b.ownerDamages, b.renterDepositReturn);
    }

    // ------------------------------------------------------------- dispute

    function raiseDispute(bytes32 bookingId) external nonReentrant returns (bytes32 assertionId) {
        Booking storage b = bookings[bookingId];
        if (msg.sender != b.owner && msg.sender != b.renter) revert NotParty();
        if (b.status != Status.ACTIVE && b.status != Status.INSPECTION) revert BadState();
        b.status = Status.DISPUTED;
        b.version += 1;
        assertionId = keccak256(abi.encodePacked("assertion", bookingId, block.timestamp));
        emit Disputed(bookingId, assertionId);
    }

    /// @dev Reference resolution (RESOLVER_ROLE); production wires the UMA OOv3 callback.
    function resolveDispute(bytes32 bookingId, bool renterWins) external onlyRole(RESOLVER_ROLE) {
        Booking storage b = bookings[bookingId];
        if (b.status != Status.DISPUTED) revert BadState();
        b.status = renterWins ? Status.RETURNED : Status.RETURNED_LATE;
        b.version += 1;
        emit Resolved(bookingId, renterWins);
    }

    // ------------------------------------------------------------- views

    function statusOf(bytes32 bookingId) external view returns (Status) {
        return bookings[bookingId].status;
    }

    function getBooking(bytes32 bookingId) external view returns (Booking memory) {
        return bookings[bookingId];
    }

    function conservationHolds(bytes32 bookingId) external view returns (bool) {
        Booking storage b = bookings[bookingId];
        uint256 protocolFee = (b.rentalFee * protocolFeeBps) / BPS;
        // Never over-distribute; exact equality holds only once the deposit is fully
        // distributed (after inspect) — enforced there.
        return b.ownerFee + b.ownerDamages + b.renterDepositReturn + protocolFee <= b.fundedAmount;
    }

    function _isActive(Status s) internal pure returns (bool) {
        return s == Status.FUNDED || s == Status.ACTIVE || s == Status.INSPECTION;
    }
}
