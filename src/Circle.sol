// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice Contribution circle (Ajo / Esusu / ROSCA), no-bid variant (build plan §4.12).
/// `capacity` members contribute `contribution` kobo each cycle; the member who has
/// waited longest (earliest join order among those who have not yet taken) receives the
/// whole pot each cycle. Deterministic and permissionless settle — no house seat, no
/// partial pot, no admin discretion. Conservation: totalCredited == totalPaidOut + collected.
contract Circle is AccessControl, ReentrancyGuard {
    bytes32 public constant RECEIPT_MIRROR_ROLE = keccak256("RECEIPT_MIRROR_ROLE");

    uint256 public immutable capacity; // N members
    uint256 public immutable contribution; // C kobo per cycle

    uint256 public cycle; // current cycle (0-based)
    uint256 public collected; // kobo collected this cycle
    uint256 public totalCredited; // total contributions (== totalPaidOut at term end)
    uint256 public totalPaidOut; // total pots paid out

    address[] public order; // join sequence
    mapping(address => bool) public isMember;
    mapping(address => uint256) public joinOrder;
    mapping(address => bool) public hasTaken;
    mapping(address => uint256) public contributedCycle; // cycle index they contributed in
    mapping(bytes32 => bool) public consumedReceipts;

    event Joined(address indexed member, uint256 order);
    event Contributed(address indexed member, uint256 cycle);
    event Settled(address indexed winner, uint256 cycle, uint256 pot);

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
        contributedCycle[msg.sender] = type(uint256).max; // never contributed
        order.push(msg.sender);
        emit Joined(msg.sender, order.length - 1);
    }

    /// @dev contributions arrive via the ReceiptMirror (Anchor receipt), one per member per cycle.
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

    /// @dev permissionless — anyone may settle once the pot is whole. Longest waiter wins.
    function settle() external nonReentrant {
        require(order.length == capacity, "not full");
        require(collected == capacity * contribution, "pot not whole");
        address winner;
        uint256 earliest = type(uint256).max;
        for (uint256 i = 0; i < order.length; i++) {
            address m = order[i];
            if (!hasTaken[m] && joinOrder[m] < earliest) {
                earliest = joinOrder[m];
                winner = m;
            }
        }
        require(winner != address(0), "no winner");
        hasTaken[winner] = true;
        uint256 pot = capacity * contribution;
        collected = 0;
        totalPaidOut += pot;
        emit Settled(winner, cycle, pot);
        cycle++;
    }

    function conserved() external view returns (bool) {
        return totalCredited == totalPaidOut + collected;
    }
}
