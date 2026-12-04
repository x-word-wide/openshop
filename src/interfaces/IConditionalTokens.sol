// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice The subset of the Gnosis Conditional Tokens (ERC-1155) API that Stake uses
/// (build plan §4.7). `collateralToken` is expressed as `address` (vs IERC20) so the
/// interface works against both the 0.5.x original and 0.8.x ports live on Base.
interface IConditionalTokens {
    /// @dev prepares a condition; the condition id is `getConditionId(oracle, questionId, outcomeSlotCount)`.
    function prepareCondition(address oracle, bytes32 questionId, uint256 outcomeSlotCount) external;

    /// @dev split `amount` of collateral into outcome tokens per `partition` (bitmask of outcomes).
    function splitPosition(
        address collateralToken,
        bytes32 parentCollectionId,
        bytes32 conditionId,
        uint256[] calldata partition,
        uint256 amount
    ) external;

    /// @dev redeem resolved positions (indexSets = bitmask of the winning outcome).
    function redeemPositions(
        address collateralToken,
        bytes32 parentCollectionId,
        bytes32 conditionId,
        uint256[] calldata indexSets
    ) external;

    /// @dev resolve a question (callable only by the condition's oracle).
    function reportPayouts(bytes32 questionId, uint256[] calldata payouts) external;

    function balanceOf(address owner, uint256 id) external view returns (uint256);

    function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes calldata data) external;

    function getConditionId(address oracle, bytes32 questionId, uint256 outcomeSlotCount) external pure returns (bytes32);

    function getCollectionId(bytes32 parentCollectionId, bytes32 conditionId, uint256 indexSet) external view returns (bytes32);

    function getPositionId(address collateralToken, bytes32 collectionId) external pure returns (uint256);
}
