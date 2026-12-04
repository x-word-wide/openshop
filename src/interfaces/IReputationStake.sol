// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Surface the EscrowVault / settlement layer needs from the reputation
/// vouch-pool contract (build plan §4.6).
interface IReputationStake {
    function stake(bytes32 handle, uint256 amount) external;

    function unstake(bytes32 handle, uint256 shareAmount) external;

    /// @dev Called by the settlement/treasury layer when a handle's escrow settles,
    /// distributing a share of the protocol fee to the handle's stakers (pro-rata).
    function accrueFee(bytes32 handle, uint256 amount) external;

    /// @dev Called by the dispute resolver on a lost dispute: burns stake pro-rata and
    /// sends the slashed amount to `beneficiary` (buyer compensation + juror rewards).
    function slash(bytes32 handle, uint256 amount, address beneficiary) external;

    function assetsOf(bytes32 handle, address staker) external view returns (uint256);

    function totalAssetsOf(bytes32 handle) external view returns (uint256);
}
