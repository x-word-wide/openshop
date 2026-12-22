// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {IKYCRegistry} from "./interfaces/IKYCRegistry.sol";
import {IReputationStake} from "./interfaces/IReputationStake.sol";

/// @notice OpenShop reputation vouch pools (build plan §4.6, Phase 2).
///
/// Stakers vouch for a handle (keyed by `keccak256(name)`, matching the Resolver) by
/// depositing the stake token into that handle's pool and receiving shares. Two flows
/// move value in and out of a pool, and both are handled by a single share-price (the
/// ERC-4626 vault accounting: `totalAssets / totalShares`):
///
///  - `accrueFee` adds settled-escrow fee share → `totalAssets` up → every staker gains
///    pro-rata (no claim step needed; the gain is realised on unstake).
///  - `slash` removes stake on a lost dispute → `totalAssets` down → every staker loses
///    pro-rata; the slashed amount compensates the buyer + rewards jurors.
///
/// Sybil rule: one KYC nullifier = one stake position (enforced via `IKYCRegistry`).
/// Self-vouch loop detection is off-chain (BuyChat anomaly detector), not this contract.
contract ReputationStake is IReputationStake, AccessControl {
    bytes32 public constant FEE_ROLE = keccak256("FEE_ROLE");
    bytes32 public constant SLASH_ROLE = keccak256("SLASH_ROLE");

    IERC20 public immutable stakeToken;
    IKYCRegistry public immutable kyc;

    struct Pool {
        uint256 totalAssets; // stake-token value held by this pool
        uint256 totalShares; // shares issued
        uint256 accruedFees; // cumulative fees credited to this pool (display/info)
    }

    mapping(bytes32 => Pool) public pools;
    mapping(bytes32 => mapping(address => uint256)) public shares; // handle -> staker -> shares
    mapping(bytes32 => bytes32) public nullifierPosition; // nullifier -> handle (one position)

    event Staked(bytes32 indexed handle, address indexed staker, uint256 amount, uint256 shares);
    event Unstaked(bytes32 indexed handle, address indexed staker, uint256 shares, uint256 amount);
    event EmergencyWithdrawn(bytes32 indexed handle, address indexed staker, uint256 shares, uint256 amount);
    event FeeAccrued(bytes32 indexed handle, uint256 amount);
    event Slashed(bytes32 indexed handle, uint256 amount, address indexed beneficiary);

    error ZeroHandle();
    error ZeroAmount();
    error KycRequired();
    error OnePositionPerNullifier();
    error InsufficientShares();
    error BadSlash();

    constructor(IERC20 stakeToken_, IKYCRegistry kyc_) {
        require(address(stakeToken_) != address(0) && address(kyc_) != address(0), "zero");
        stakeToken = stakeToken_;
        kyc = kyc_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    function stake(bytes32 handle, uint256 amount) external {
        if (handle == bytes32(0)) revert ZeroHandle();
        if (amount == 0) revert ZeroAmount();

        bytes32 nullifier = kyc.accountNullifier(msg.sender);
        if (nullifier == bytes32(0)) revert KycRequired();
        bytes32 existing = nullifierPosition[nullifier];
        if (existing != bytes32(0) && existing != handle) revert OnePositionPerNullifier();

        Pool storage p = pools[handle];
        uint256 sharesMinted = _toShares(p, amount);
        if (sharesMinted == 0) revert ZeroAmount();

        stakeToken.transferFrom(msg.sender, address(this), amount);
        p.totalAssets += amount;
        p.totalShares += sharesMinted;
        shares[handle][msg.sender] += sharesMinted;
        if (existing == bytes32(0)) nullifierPosition[nullifier] = handle;

        emit Staked(handle, msg.sender, amount, sharesMinted);
    }

    function unstake(bytes32 handle, uint256 shareAmount) external {
        if (shareAmount == 0) revert ZeroAmount();
        Pool storage p = pools[handle];
        uint256 userShares = shares[handle][msg.sender];
        if (shareAmount > userShares) revert InsufficientShares();

        uint256 assets = _toAssets(p, shareAmount);
        shares[handle][msg.sender] = userShares - shareAmount;
        p.totalShares -= shareAmount;
        p.totalAssets -= assets;

        if (shares[handle][msg.sender] == 0) {
            bytes32 nullifier = kyc.accountNullifier(msg.sender);
            if (nullifierPosition[nullifier] == handle) nullifierPosition[nullifier] = bytes32(0);
        }

        stakeToken.transfer(msg.sender, assets);
        emit Unstaked(handle, msg.sender, shareAmount, assets);
    }

    /// @notice Emergency withdraw — allows stakers to exit even if the contract is compromised.
    /// @dev Bypasses normal accounting and transfers the user's pro-rata share of totalAssets.
    function emergencyWithdraw(bytes32 handle) external {
        Pool storage p = pools[handle];
        uint256 userShares = shares[handle][msg.sender];
        if (userShares == 0) revert InsufficientShares();

        // Calculate pro-rata share of total assets
        uint256 assets = _toAssets(p, userShares);
        
        // Clear the position
        shares[handle][msg.sender] = 0;
        p.totalShares -= userShares;
        p.totalAssets -= assets;

        // Clear nullifier position
        bytes32 nullifier = kyc.accountNullifier(msg.sender);
        if (nullifierPosition[nullifier] == handle) {
            nullifierPosition[nullifier] = bytes32(0);
        }

        stakeToken.transfer(msg.sender, assets);
        emit EmergencyWithdrawn(handle, msg.sender, userShares, assets);
    }

    function accrueFee(bytes32 handle, uint256 amount) external onlyRole(FEE_ROLE) {
        if (amount == 0) revert ZeroAmount();
        Pool storage p = pools[handle];
        stakeToken.transferFrom(msg.sender, address(this), amount);
        p.totalAssets += amount;
        p.accruedFees += amount;
        emit FeeAccrued(handle, amount);
    }

    function slash(bytes32 handle, uint256 amount, address beneficiary) external onlyRole(SLASH_ROLE) {
        if (beneficiary == address(0) || amount == 0) revert BadSlash();
        Pool storage p = pools[handle];
        if (amount > p.totalAssets) revert BadSlash();
        p.totalAssets -= amount;
        stakeToken.transfer(beneficiary, amount);
        emit Slashed(handle, amount, beneficiary);
    }

    // --------------------------------------------------------------- views

    function assetsOf(bytes32 handle, address staker) external view returns (uint256) {
        Pool storage p = pools[handle];
        if (p.totalShares == 0) return 0;
        return shares[handle][staker] * p.totalAssets / p.totalShares;
    }

    function totalAssetsOf(bytes32 handle) external view returns (uint256) {
        return pools[handle].totalAssets;
    }

    function _toShares(Pool storage p, uint256 assets) internal view returns (uint256) {
        if (p.totalShares == 0 || p.totalAssets == 0) return assets;
        return assets * p.totalShares / p.totalAssets;
    }

    function _toAssets(Pool storage p, uint256 shareAmount) internal view returns (uint256) {
        if (p.totalShares == 0) return 0;
        return shareAmount * p.totalAssets / p.totalShares;
    }
}
