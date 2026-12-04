// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice Contribution circle with a sealed-bid auction (build plan §4.12, the "bid
/// ROSCA" added after the no-bid variant). Each cycle, eligible members (who have not yet
/// taken the pot) commit a blind bid = the discount they accept on the pot. The **lowest
/// discount wins** (takes the most); the discount stays in the vault and accumulates into
/// the `patiencePool` (§4.12 — split across patient members, §4.14). No-bid fallback: if
/// no valid bid is revealed, the pot is assigned **at par** to the longest waiter
/// (deterministic, permissionless) — exactly the no-bid ROSCA rotation.
///
/// Conservation: `totalCredited == totalPaidOut + collected + patiencePool`.
contract BidCircle is AccessControl, ReentrancyGuard {
    bytes32 public constant RECEIPT_MIRROR_ROLE = keccak256("RECEIPT_MIRROR_ROLE");

    uint256 public immutable capacity;
    uint256 public immutable contribution;

    uint256 public cycle;
    uint256 public collected;
    uint256 public totalCredited;
    uint256 public totalPaidOut;
    uint256 public patiencePool; // accumulated discounts (§4.12)

    address[] public order;
    mapping(address => bool) public isMember;
    mapping(address => uint256) public joinOrder;
    mapping(address => bool) public hasTaken;
    mapping(address => uint256) public contributedCycle;
    mapping(bytes32 => bool) public consumedReceipts;

    struct Bid {
        bytes32 commitment; // keccak256(discount, salt)
        bool revealed;
        uint256 discount; // kobo forgone
    }

    mapping(uint256 => mapping(address => Bid)) public bids; // cycle -> member -> bid
    mapping(uint256 => uint256) public revealedCount; // per cycle

    event Joined(address indexed member, uint256 order);
    event Contributed(address indexed member, uint256 cycle);
    event BidCommitted(address indexed member, uint256 cycle);
    event BidRevealed(address indexed member, uint256 cycle, uint256 discount);
    event Settled(address indexed winner, uint256 cycle, uint256 pot, uint256 discount);

    constructor(uint256 capacity_, uint256 contribution_, address admin) {
        require(capacity_ >= 2, "capacity < 2");
        require(contribution_ > 0, "zero contribution");
        capacity = capacity_;
        contribution = contribution_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RECEIPT_MIRROR_ROLE, admin);
    }

    function join() external {
        require(order.length < capacity, "circle full");
        require(!isMember[msg.sender], "already joined");
        isMember[msg.sender] = true;
        joinOrder[msg.sender] = order.length;
        contributedCycle[msg.sender] = type(uint256).max;
        order.push(msg.sender);
        emit Joined(msg.sender, order.length - 1);
    }

    function contribute(address member, bytes32 nonce) external onlyRole(RECEIPT_MIRROR_ROLE) {
        require(isMember[member], "not member");
        require(contributedCycle[member] != cycle, "already contributed");
        require(nonce != bytes32(0), "zero nonce");
        require(!consumedReceipts[nonce], "replayed");
        consumedReceipts[nonce] = true;
        contributedCycle[member] = cycle;
        collected += contribution;
        totalCredited += contribution;
        emit Contributed(member, cycle);
    }

    // ------------------------------------------------------------- sealed bid

    /// @dev Eligible members commit a blind bid (keccak256(discount, salt)).
    function commitBid(bytes32 commitment) external {
        require(isMember[msg.sender] && !hasTaken[msg.sender], "not eligible");
        require(contributedCycle[msg.sender] == cycle, "not contributed");
        require(bids[cycle][msg.sender].commitment == bytes32(0), "already bid");
        bids[cycle][msg.sender].commitment = commitment;
        emit BidCommitted(msg.sender, cycle);
    }

    /// @dev Reveal the committed discount. Bids from past recipients are rejected (§4.12).
    function revealBid(uint256 discount, bytes32 salt) external {
        Bid storage b = bids[cycle][msg.sender];
        require(b.commitment != bytes32(0) && !b.revealed, "no bid");
        require(keccak256(abi.encodePacked(discount, salt)) == b.commitment, "bad reveal");
        require(discount < capacity * contribution, "discount >= pot");
        require(!hasTaken[msg.sender], "past recipient");
        b.revealed = true;
        b.discount = discount;
        revealedCount[cycle] += 1;
        emit BidRevealed(msg.sender, cycle, discount);
    }

    /// @dev Permissionless settle once the pot is whole. Lowest discount wins; if no bid
    /// was revealed, the longest waiter takes the pot at par (§4.12 no-bid fallback).
    function settle() external nonReentrant {
        require(order.length == capacity, "not full");
        require(collected == capacity * contribution, "pot not whole");

        uint256 pot = capacity * contribution;
        address winner;
        uint256 discount;

        if (revealedCount[cycle] > 0) {
            // lowest discount wins
            uint256 lowest = type(uint256).max;
            for (uint256 i = 0; i < order.length; i++) {
                address m = order[i];
                Bid storage b = bids[cycle][m];
                if (b.revealed && !hasTaken[m] && b.discount < lowest) {
                    lowest = b.discount;
                    winner = m;
                }
            }
            discount = lowest;
        } else {
            // no-bid fallback: longest waiter at par
            uint256 earliest = type(uint256).max;
            for (uint256 i = 0; i < order.length; i++) {
                address m = order[i];
                if (!hasTaken[m] && joinOrder[m] < earliest) {
                    earliest = joinOrder[m];
                    winner = m;
                }
            }
            discount = 0;
        }

        require(winner != address(0), "no winner");
        hasTaken[winner] = true;
        collected = 0;
        totalPaidOut += pot - discount;
        patiencePool += discount;
        emit Settled(winner, cycle, pot, discount);
        cycle++;
    }

    function conserved() external view returns (bool) {
        return totalCredited == totalPaidOut + collected + patiencePool;
    }
}
