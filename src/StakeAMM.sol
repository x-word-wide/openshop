// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "openzeppelin-contracts/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";

/// @notice OpenShop Stake AMM — the Phase-3 pricing layer (build plan §4.7).
///
/// A fixed-product market maker over a binary YES/NO pair. LPs seed the pool with
/// collateral; traders `buy` an outcome at a price that moves with volume; a taker fee
/// (∝ shares × rate × p × (1−p)) accrues to the pool for LPs ("maker rebates"). The
/// reserves map 1:1 to Gnosis CTF outcome-token positions (the market mints/redeems via
/// CTF); this contract holds the collateral and does the pricing math.
///
/// Pricing (constant product `yesReserve × noReserve = k`, with the collateral split into
/// YES+NO on each buy — see §4.7 "Taker fee ∝ shares × rate × p × (1−p)"):
///
///   grossShares = amount · (buyReserve + sellReserve + amount) / (sellReserve + amount)
///   p           = sellReserve / (buyReserve + sellReserve)         // bought outcome's odds
///   feeShares   = grossShares · takerFeeBps · p · (1−p) / BPS²
///   netShares   = grossShares − feeShares
///
/// The trader receives `netShares` of the bought outcome; the `feeShares` stay in the pool.
contract StakeAMM is Ownable, ReentrancyGuard {
    uint256 public constant BPS = 10_000;

    IERC20 public immutable collateral;
    uint256 public yesReserve;
    uint256 public noReserve;
    uint256 public takerFeeBps; // e.g. 200 = 2%
    uint256 public totalFeeShares; // accumulated taker fees (in outcome-token shares)
    address public treasury;

    event LiquidityAdded(address indexed lp, uint256 amount);
    event LiquidityRemoved(address indexed lp, uint256 amount);
    event Bought(address indexed trader, bool direction, uint256 investment, uint256 shares, uint256 feeShares);
    event FeesWithdrawn(address indexed treasury, uint256 amount);

    error ZeroAmount();
    error BadFee();
    error InsufficientLiquidity();
    error SlippageExceeded();

    constructor(IERC20 collateral_, uint256 takerFeeBps_) Ownable(msg.sender) {
        require(address(collateral_) != address(0), "zero");
        collateral = collateral_;
        _setTakerFeeBps(takerFeeBps_);
        treasury = msg.sender;
    }

    function setTakerFeeBps(uint256 bps) external onlyOwner {
        _setTakerFeeBps(bps);
    }

    function setTreasury(address treasury_) external onlyOwner {
        require(treasury_ != address(0), "zero");
        treasury = treasury_;
    }

    function _setTakerFeeBps(uint256 bps) internal {
        if (bps > BPS / 2) revert BadFee(); // cap at 50%
        takerFeeBps = bps;
    }

    /// @notice LP seeds the pool with `amount` collateral (adds `amount` to each reserve).
    function addLiquidity(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        collateral.transferFrom(msg.sender, address(this), amount);
        yesReserve += amount;
        noReserve += amount;
        emit LiquidityAdded(msg.sender, amount);
    }

    /// @notice LP removes liquidity. Pro-rata withdrawal from both reserves.
    /// @param amount The amount of collateral to remove (must be <= min(yesReserve, noReserve)).
    function removeLiquidity(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (amount > yesReserve || amount > noReserve) revert InsufficientLiquidity();
        
        yesReserve -= amount;
        noReserve -= amount;
        collateral.transfer(msg.sender, amount);
        emit LiquidityRemoved(msg.sender, amount);
    }

    /// @notice Buy an outcome with `amount` collateral. Returns the net outcome-token
    /// shares received (after the taker fee). The outcome tokens are minted to the trader
    /// by the market via CTF; this contract only prices the trade and moves collateral.
    /// @param direction True for YES, false for NO.
    /// @param amount The amount of collateral to spend.
    /// @param minShares Minimum shares to receive (slippage protection). Reverts if netShares < minShares.
    function buy(bool direction, uint256 amount, uint256 minShares) external nonReentrant returns (uint256 netShares) {
        if (amount == 0) revert ZeroAmount();
        collateral.transferFrom(msg.sender, address(this), amount);

        (uint256 buyReserve, uint256 sellReserve) = direction ? (yesReserve, noReserve) : (noReserve, yesReserve);

        uint256 grossShares = (amount * (buyReserve + sellReserve + amount)) / (sellReserve + amount);
        uint256 feeShares = _takerFee(grossShares, buyReserve, sellReserve);
        netShares = grossShares - feeShares;

        // Slippage protection
        if (netShares < minShares) revert SlippageExceeded();

        // Pool receives the trader's `amount` of the opposite outcome; it gives out
        // `grossShares` of the bought outcome, keeping `feeShares` as LP reward.
        if (direction) {
            yesReserve = buyReserve + amount - netShares;
            noReserve = sellReserve + amount;
        } else {
            noReserve = buyReserve + amount - netShares;
            yesReserve = sellReserve + amount;
        }
        totalFeeShares += feeShares;

        emit Bought(msg.sender, direction, amount, netShares, feeShares);
    }

    /// @dev Taker fee in shares: grossShares · rate · p · (1−p), where rate = takerFeeBps/BPS
    /// and p is the bought outcome's implied probability (both as fractions). In integer
    /// arithmetic: shares · takerFeeBps · p · (BPS−p) / BPS³.
    function _takerFee(uint256 shares, uint256 buyReserve, uint256 sellReserve) internal view returns (uint256) {
        uint256 p = (sellReserve * BPS) / (buyReserve + sellReserve);
        return (shares * takerFeeBps * p * (BPS - p)) / (BPS * BPS * BPS);
    }

    /// @dev The taker-fee shares are realised as collateral on withdrawal (they map to
    /// collateral via CTF merge). For the reference, treasury may sweep the fee shares.
    function withdrawFees() external onlyOwner {
        uint256 amount = totalFeeShares;
        if (amount == 0) revert ZeroAmount();
        totalFeeShares = 0;
        // Transfer the fee shares as collateral to the treasury
        collateral.transfer(treasury, amount);
        emit FeesWithdrawn(treasury, amount);
    }

    /// @notice Price of the YES outcome (implied probability), in BPS.
    function yesPriceBps() external view returns (uint256) {
        if (yesReserve + noReserve == 0) return BPS / 2;
        return (noReserve * BPS) / (yesReserve + noReserve);
    }
}
