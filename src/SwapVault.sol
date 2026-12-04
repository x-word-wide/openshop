// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice OpenShop swaps (build plan §4.24) — two-way barter with equal protection fees.
/// No item price is paid; each party lists what they have (`itemHash`) and what they want
/// (`wantsHash`). Each pays an identical `protectionFee` (from ProtocolConfig) into the
/// vault — protection, not payment for the item. Book-entry kobo accounting (§4.32).
///
/// Sequence: both accept → fees locked → initiator sends with proof → counterparty
/// confirms → counterparty sends with proof → initiator confirms → complete (both fees
/// kept as service revenue). Cancellation is allowed only before either item is sent
/// (full refund); after a send, only a dispute is possible.
///
/// Dispute outcomes (`DisputeOutcome`): refund_both / refund_initiator /
/// refund_counterparty / platform_keeps. Conservation:
/// `feesKept + initiatorRefund + counterpartyRefund == totalFees` (== 2 × protectionFee).
contract SwapVault is AccessControl, ReentrancyGuard {
    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");

    enum Status { NONE, CREATED, FEES_LOCKED, INITIATOR_SENT, COUNTERPARTY_CONFIRMED, COUNTERPARTY_SENT, COMPLETED, CANCELLED, DISPUTED, RESOLVED }
    enum DisputeOutcome { REFUND_BOTH, REFUND_INITIATOR, REFUND_COUNTERPARTY, PLATFORM_KEEPS }

    struct Swap {
        address initiator;
        address counterparty;
        bytes32 initiatorItemHash; // what the initiator has
        bytes32 initiatorWantsHash; // wantsInReturn
        bytes32 counterpartyItemHash;
        bytes32 counterpartyWantsHash;
        uint256 protectionFee; // per party, snapshot at creation
        bytes32 initiatorProofHash; // proof at initiator's send
        bytes32 counterpartyProofHash;
        bool initiatorAccepted;
        bool counterpartyAccepted;
        uint256 totalFees; // 2 × protectionFee
        uint256 feesKept; // service revenue
        uint256 initiatorRefund;
        uint256 counterpartyRefund;
        Status status;
        uint8 version;
    }

    mapping(bytes32 => Swap) public swaps;
    uint256 public protectionFee = 100; // ₦1 (100 kobo), from ProtocolConfig (§4.24)
    uint256 private _nonce;

    event SwapCreated(bytes32 indexed swapId, address indexed initiator, address indexed counterparty);
    event SwapAccepted(bytes32 indexed swapId, address indexed party);
    event Sent(bytes32 indexed swapId, address indexed party, bytes32 proofHash);
    event Confirmed(bytes32 indexed swapId, address indexed party);
    event SwapCompleted(bytes32 indexed swapId);
    event SwapCancelled(bytes32 indexed swapId);
    event SwapDisputed(bytes32 indexed swapId, bytes32 assertionId);
    event SwapResolved(bytes32 indexed swapId, DisputeOutcome outcome);

    error NotParty();
    error BadState();
    error ZeroHash();
    error AlreadyAccepted();
    error Conservation();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RESOLVER_ROLE, admin);
    }

    function setProtectionFee(uint256 fee) external onlyRole(DEFAULT_ADMIN_ROLE) {
        protectionFee = fee;
    }

    // ------------------------------------------------------------- lifecycle

    function createSwap(
        address initiator,
        address counterparty,
        bytes32 initiatorItemHash,
        bytes32 initiatorWantsHash,
        bytes32 counterpartyItemHash,
        bytes32 counterpartyWantsHash
    ) external returns (bytes32 swapId) {
        if (initiator == address(0) || counterparty == address(0)) revert ZeroHash();
        require(msg.sender == initiator, "not initiator");
        require(initiator != counterparty, "same party");
        require(initiatorItemHash != bytes32(0) && counterpartyItemHash != bytes32(0), "zero item");

        swapId = keccak256(abi.encodePacked(block.chainid, address(this), ++_nonce));
        Swap storage s = swaps[swapId];
        s.initiator = initiator;
        s.counterparty = counterparty;
        s.initiatorItemHash = initiatorItemHash;
        s.initiatorWantsHash = initiatorWantsHash;
        s.counterpartyItemHash = counterpartyItemHash;
        s.counterpartyWantsHash = counterpartyWantsHash;
        s.protectionFee = protectionFee; // snapshot
        s.status = Status.CREATED;
        emit SwapCreated(swapId, initiator, counterparty);
    }

    /// @dev Each party accepts; once both accept, the two fees are locked.
    function accept(bytes32 swapId) external nonReentrant {
        Swap storage s = swaps[swapId];
        if (s.status != Status.CREATED) revert BadState();
        if (msg.sender == s.initiator) {
            if (s.initiatorAccepted) revert AlreadyAccepted();
            s.initiatorAccepted = true;
        } else if (msg.sender == s.counterparty) {
            if (s.counterpartyAccepted) revert AlreadyAccepted();
            s.counterpartyAccepted = true;
        } else {
            revert NotParty();
        }
        if (s.initiatorAccepted && s.counterpartyAccepted) {
            s.totalFees = 2 * s.protectionFee;
            s.status = Status.FEES_LOCKED;
        }
        s.version += 1;
        emit SwapAccepted(swapId, msg.sender);
    }

    /// @dev The initiator sends first; the counterparty sends after confirming receipt.
    function send(bytes32 swapId, bytes32 proofHash) external nonReentrant {
        Swap storage s = swaps[swapId];
        if (proofHash == bytes32(0)) revert ZeroHash();
        if (msg.sender == s.initiator && s.status == Status.FEES_LOCKED) {
            s.initiatorProofHash = proofHash;
            s.status = Status.INITIATOR_SENT;
        } else if (msg.sender == s.counterparty && s.status == Status.COUNTERPARTY_CONFIRMED) {
            s.counterpartyProofHash = proofHash;
            s.status = Status.COUNTERPARTY_SENT;
        } else {
            revert BadState();
        }
        s.version += 1;
        emit Sent(swapId, msg.sender, proofHash);
    }

    function confirm(bytes32 swapId) external nonReentrant {
        Swap storage s = swaps[swapId];
        if (msg.sender == s.counterparty && s.status == Status.INITIATOR_SENT) {
            s.status = Status.COUNTERPARTY_CONFIRMED;
        } else if (msg.sender == s.initiator && s.status == Status.COUNTERPARTY_SENT) {
            s.status = Status.COMPLETED;
            s.feesKept = s.totalFees; // both fees kept as service revenue
            emit SwapCompleted(swapId);
        } else {
            revert BadState();
        }
        s.version += 1;
        emit Confirmed(swapId, msg.sender);
    }

    /// @dev Cancel only before either item is sent — full refund to both parties.
    function cancel(bytes32 swapId) external nonReentrant {
        Swap storage s = swaps[swapId];
        if (msg.sender != s.initiator && msg.sender != s.counterparty) revert NotParty();
        if (s.status != Status.CREATED && s.status != Status.FEES_LOCKED) revert BadState();
        s.status = Status.CANCELLED;
        s.initiatorRefund = s.protectionFee;
        s.counterpartyRefund = s.protectionFee;
        s.version += 1;
        emit SwapCancelled(swapId);
    }

    // ------------------------------------------------------------- dispute

    function raiseDispute(bytes32 swapId) external nonReentrant returns (bytes32 assertionId) {
        Swap storage s = swaps[swapId];
        if (msg.sender != s.initiator && msg.sender != s.counterparty) revert NotParty();
        if (s.status != Status.INITIATOR_SENT && s.status != Status.COUNTERPARTY_CONFIRMED && s.status != Status.COUNTERPARTY_SENT) {
            revert BadState(); // a dispute is only possible after a send
        }
        s.status = Status.DISPUTED;
        s.version += 1;
        assertionId = keccak256(abi.encodePacked("assertion", swapId, block.timestamp));
        emit SwapDisputed(swapId, assertionId);
    }

    /// @dev Reference resolution (RESOLVER_ROLE); production wires the UMA OOv3 callback.
    function resolveDispute(bytes32 swapId, DisputeOutcome outcome) external onlyRole(RESOLVER_ROLE) {
        Swap storage s = swaps[swapId];
        if (s.status != Status.DISPUTED) revert BadState();

        if (outcome == DisputeOutcome.REFUND_BOTH) {
            s.initiatorRefund = s.protectionFee;
            s.counterpartyRefund = s.protectionFee;
        } else if (outcome == DisputeOutcome.REFUND_INITIATOR) {
            s.initiatorRefund = s.protectionFee;
            s.feesKept = s.protectionFee; // counterparty's fee kept
        } else if (outcome == DisputeOutcome.REFUND_COUNTERPARTY) {
            s.counterpartyRefund = s.protectionFee;
            s.feesKept = s.protectionFee; // initiator's fee kept
        } else {
            s.feesKept = s.totalFees; // platform_keeps
        }

        if (s.feesKept + s.initiatorRefund + s.counterpartyRefund != s.totalFees) revert Conservation();
        s.status = Status.RESOLVED;
        s.version += 1;
        emit SwapResolved(swapId, outcome);
    }

    // ------------------------------------------------------------- views

    function statusOf(bytes32 swapId) external view returns (Status) {
        return swaps[swapId].status;
    }

    function getSwap(bytes32 swapId) external view returns (Swap memory) {
        return swaps[swapId];
    }

    function conservationHolds(bytes32 swapId) external view returns (bool) {
        Swap storage s = swaps[swapId];
        return s.feesKept + s.initiatorRefund + s.counterpartyRefund == s.totalFees;
    }
}
