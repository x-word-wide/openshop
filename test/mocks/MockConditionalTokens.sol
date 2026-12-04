// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";

/// @notice Faithful test harness for the Gnosis Conditional Tokens subset Stake uses
/// (test-only — NOT production code). Implements the CTF ID math and split/redeem/report
/// semantics so the StakeMarketFactory can be tested without the 0.5.x Gnosis original.
contract MockConditionalTokens {
    struct Condition {
        address oracle;
        bytes32 questionId;
        uint256 outcomeSlotCount;
        uint256[] payouts;
        bool resolved;
        uint256 denominator;
    }

    mapping(bytes32 => Condition) public conditions; // conditionId -> condition
    mapping(bytes32 => bytes32) public conditionForQuestion; // questionId -> conditionId
    mapping(uint256 => mapping(address => uint256)) public _balances; // positionId -> owner -> balance

    event ConditionPreparation(bytes32 indexed conditionId, address indexed oracle, bytes32 indexed questionId, uint256 outcomeSlotCount);
    event PositionSplit(address indexed stakeholder, bytes32 indexed conditionId, uint256 amount);
    event PayoutRedemption(address indexed redeemer, bytes32 indexed conditionId, uint256 amount);

    // --------------------------------------------------------------- ID math (CTHelpers)

    function getConditionId(address oracle, bytes32 questionId, uint256 outcomeSlotCount) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(oracle, questionId, outcomeSlotCount));
    }

    function getCollectionId(bytes32 parentCollectionId, bytes32 conditionId, uint256 indexSet) public pure returns (bytes32) {
        return keccak256(abi.encodePacked(parentCollectionId, conditionId, indexSet));
    }

    function getPositionId(address collateralToken, bytes32 collectionId) public pure returns (uint256) {
        return uint256(keccak256(abi.encodePacked(collateralToken, collectionId)));
    }

    // --------------------------------------------------------------- lifecycle

    function prepareCondition(address oracle, bytes32 questionId, uint256 outcomeSlotCount) external {
        bytes32 conditionId = getConditionId(oracle, questionId, outcomeSlotCount);
        conditions[conditionId] = Condition(oracle, questionId, outcomeSlotCount, new uint256[](0), false, 0);
        conditionForQuestion[questionId] = conditionId;
        emit ConditionPreparation(conditionId, oracle, questionId, outcomeSlotCount);
    }

    function splitPosition(
        address collateralToken,
        bytes32 parentCollectionId,
        bytes32 conditionId,
        uint256[] calldata partition,
        uint256 amount
    ) external {
        IERC20(collateralToken).transferFrom(msg.sender, address(this), amount);
        for (uint256 i = 0; i < partition.length; i++) {
            uint256 idx = partition[i];
            bytes32 collectionId = getCollectionId(parentCollectionId, conditionId, idx);
            uint256 positionId = getPositionId(collateralToken, collectionId);
            _balances[positionId][msg.sender] += amount;
        }
        emit PositionSplit(msg.sender, conditionId, amount);
    }

    function redeemPositions(
        address collateralToken,
        bytes32 parentCollectionId,
        bytes32 conditionId,
        uint256[] calldata indexSets
    ) external {
        Condition storage c = conditions[conditionId];
        require(c.resolved, "not resolved");
        uint256 total = 0;
        for (uint256 i = 0; i < indexSets.length; i++) {
            uint256 idx = indexSets[i];
            bytes32 collectionId = getCollectionId(parentCollectionId, conditionId, idx);
            uint256 positionId = getPositionId(collateralToken, collectionId);
            uint256 bal = _balances[positionId][msg.sender];
            if (bal == 0) continue;
            _balances[positionId][msg.sender] = 0;
            total += (c.payouts[idx - 1] * bal) / c.denominator;
        }
        if (total > 0) {
            IERC20(collateralToken).transfer(msg.sender, total);
        }
        emit PayoutRedemption(msg.sender, conditionId, total);
    }

    function reportPayouts(bytes32 questionId, uint256[] calldata payouts) external {
        bytes32 conditionId = conditionForQuestion[questionId];
        require(conditionId != bytes32(0), "unknown question");
        Condition storage c = conditions[conditionId];
        require(msg.sender == c.oracle, "not oracle");
        uint256 denom = 0;
        for (uint256 i = 0; i < payouts.length; i++) {
            denom += payouts[i];
        }
        require(denom > 0, "zero payout");
        c.payouts = payouts;
        c.denominator = denom;
        c.resolved = true;
    }

    // --------------------------------------------------------------- token plumbing

    function balanceOf(address owner, uint256 id) external view returns (uint256) {
        return _balances[id][owner];
    }

    function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes calldata) external {
        require(_balances[id][from] >= amount, "insufficient balance");
        _balances[id][from] -= amount;
        _balances[id][to] += amount;
    }
}
