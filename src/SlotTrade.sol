// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice FoodBarn slot trading (build plan §4.15, FB2). A funded member lists their
/// fulfilment slot for sale. A buyer locks the ask price plus a flat ₦1,000 fee (kobo).
/// On acceptance 100% of the bid goes to the seller and the ₦1,000 to FoodBarn; on
/// decline / expiry / freeze the buyer is refunded in full. Kobo book-entries (no token),
/// credited via the ReceiptMirror.
contract SlotTrade is AccessControl, ReentrancyGuard {
    bytes32 public constant RECEIPT_MIRROR_ROLE = keccak256("RECEIPT_MIRROR_ROLE");

    uint256 public constant SLOT_FEE = 100_000; // ₦1,000 in kobo

    enum Status { OPEN, BID, ACCEPTED, DECLINED, FROZEN }

    struct Slot {
        address seller;
        uint256 askPrice;
        address bidder;
        uint256 bid;
        uint256 bidFee;
        Status status;
    }

    mapping(uint256 => Slot) public slots;
    mapping(address => uint256) public balances; // kobo book-entries
    mapping(bytes32 => bool) public consumedReceipts;

    uint256 private _nonce;

    // conservation: totalCredited == totalBalance + totalLocked + totalFees
    uint256 public totalCredited;
    uint256 public totalBalance; // sum of balances[]
    uint256 public totalLocked; // (bid + fee) held in BID-status slots
    uint256 public totalFees; // ₦1,000 fees collected (to FoodBarn treasury)

    event SlotListed(uint256 indexed slotId, address indexed seller, uint256 askPrice);
    event SlotBid(uint256 indexed slotId, address indexed bidder, uint256 bid);
    event SlotAccepted(uint256 indexed slotId, address indexed seller, uint256 bid);
    event SlotDeclined(uint256 indexed slotId);
    event SlotFrozen(uint256 indexed slotId);
    event Credited(address indexed user, uint256 amount, bytes32 nonce);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RECEIPT_MIRROR_ROLE, admin);
    }

    function credit(address user, uint256 amountKobo, bytes32 nonce)
        external
        onlyRole(RECEIPT_MIRROR_ROLE)
    {
        require(user != address(0), "zero user");
        require(amountKobo > 0, "zero amount");
        require(nonce != bytes32(0), "zero nonce");
        require(!consumedReceipts[nonce], "replayed");
        consumedReceipts[nonce] = true;
        balances[user] += amountKobo;
        totalCredited += amountKobo;
        totalBalance += amountKobo;
        emit Credited(user, amountKobo, nonce);
    }

    function listSlot(uint256 askPrice) external returns (uint256 slotId) {
        require(askPrice > 0, "zero price");
        slotId = ++_nonce;
        slots[slotId] = Slot({
            seller: msg.sender,
            askPrice: askPrice,
            bidder: address(0),
            bid: 0,
            bidFee: 0,
            status: Status.OPEN
        });
        emit SlotListed(slotId, msg.sender, askPrice);
    }

    function bidOnSlot(uint256 slotId) external nonReentrant {
        Slot storage s = slots[slotId];
        require(s.status == Status.OPEN, "not open");
        require(msg.sender != s.seller, "self-bid");
        uint256 total = s.askPrice + SLOT_FEE;
        require(balances[msg.sender] >= total, "insufficient");
        balances[msg.sender] -= total;
        totalBalance -= total;
        totalLocked += total;
        s.bidder = msg.sender;
        s.bid = s.askPrice;
        s.bidFee = SLOT_FEE;
        s.status = Status.BID;
        emit SlotBid(slotId, msg.sender, s.askPrice);
    }

    function acceptSlot(uint256 slotId) external nonReentrant {
        Slot storage s = slots[slotId];
        require(msg.sender == s.seller, "not seller");
        require(s.status == Status.BID, "not bid");
        uint256 total = s.bid + s.bidFee;
        s.status = Status.ACCEPTED;
        balances[s.seller] += s.bid;
        totalLocked -= total;
        totalBalance += s.bid;
        totalFees += s.bidFee;
        emit SlotAccepted(slotId, s.seller, s.bid);
    }

    function declineSlot(uint256 slotId) external nonReentrant {
        Slot storage s = slots[slotId];
        require(msg.sender == s.seller, "not seller");
        require(s.status == Status.BID, "not bid");
        uint256 total = s.bid + s.bidFee;
        s.status = Status.DECLINED;
        balances[s.bidder] += total;
        totalLocked -= total;
        totalBalance += total;
        emit SlotDeclined(slotId);
    }

    /// @dev T-24h pre-dispatch freeze — anyone may freeze a stale pending bid to refund it.
    function freezeSlot(uint256 slotId) external nonReentrant {
        Slot storage s = slots[slotId];
        require(s.status == Status.BID, "not bid");
        uint256 total = s.bid + s.bidFee;
        s.status = Status.FROZEN;
        balances[s.bidder] += total;
        totalLocked -= total;
        totalBalance += total;
        emit SlotFrozen(slotId);
    }

    function conserved() external view returns (bool) {
        return totalCredited == totalBalance + totalLocked + totalFees;
    }

    function statusOf(uint256 slotId) external view returns (Status) {
        return slots[slotId].status;
    }
}
