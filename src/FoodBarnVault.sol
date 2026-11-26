// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice OpenShop FoodBarnVault — L3 custody for group food purchase & layaway
/// (build plan §4.15). Fully on-chain: wallet balances, 90/10 split, box marks, group
/// pots and hub redemptions are on-chain state. Balances are integer kobo backed 1:1 by
/// Anchor receipts (no token).
///
/// Money model (§4.15): a top-up credits `available`; `markBoxes` debits available and
/// allocates 90% to `foodPool` + 10% to `pendingFee` (7% treasury + 3% reserve), where
/// the fee stays pending until a unit dispatches. Pausing refunds all unused balances
/// including the fee — never credit. `foodOnly` (parent/gift) is never withdrawable.
contract FoodBarnVault is AccessControl, ReentrancyGuard {
    bytes32 public constant RECEIPT_MIRROR_ROLE = keccak256("RECEIPT_MIRROR_ROLE");
    bytes32 public constant DISPATCHER_ROLE = keccak256("DISPATCHER_ROLE");

    uint256 public constant BPS = 10_000;
    uint256 public constant FOOD_BPS = 9_000; // 90% food pool
    uint256 public constant FEE_BPS = 1_000; // 10% = 7% treasury + 3% reserve

    struct Wallet {
        uint256 available; // spendable cash
        uint256 foodPool; // allocated to food, not yet dispatched
        uint256 foodOnly; // parent/gift credits, non-withdrawable as cash
        uint256 pendingFee; // 10% fee, pending until dispatch (not spendable by treasury)
    }

    mapping(address => Wallet) public wallets;
    mapping(bytes32 => bool) public consumedReceipts;

    // Conservation trackers.
    uint256 public totalCredited; // sum of fundWallet + mintFoodOnly
    uint256 public totalBalance; // sum of all wallet balances (available+foodPool+foodOnly+pendingFee)
    uint256 public totalTreasury; // fees moved to treasury on dispatch
    uint256 public totalPaidOut; // foodPool moved to supplier on dispatch
    uint256 public totalRefunded; // returned to users (cash-equivalent only)

    event Funded(address indexed user, uint256 amount, bytes32 nonce);
    event FoodOnlyMinted(address indexed user, uint256 amount, bytes32 nonce);
    event BoxesMarked(address indexed user, uint256 amount, uint256 food, uint256 fee);
    event Dispatched(address indexed user, uint256 food, uint256 fee);
    event Refunded(address indexed user, uint256 amount);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RECEIPT_MIRROR_ROLE, admin);
        _grantRole(DISPATCHER_ROLE, admin);
    }

    function _consumeNonce(bytes32 nonce) internal {
        require(nonce != bytes32(0), "zero nonce");
        require(!consumedReceipts[nonce], "replayed");
        consumedReceipts[nonce] = true;
    }

    function fundWallet(address user, uint256 amountKobo, bytes32 nonce)
        external
        onlyRole(RECEIPT_MIRROR_ROLE)
    {
        require(user != address(0), "zero user");
        require(amountKobo > 0, "zero amount");
        _consumeNonce(nonce);
        wallets[user].available += amountKobo;
        totalCredited += amountKobo;
        totalBalance += amountKobo;
        emit Funded(user, amountKobo, nonce);
    }

    /// @notice parent/gift credits — non-withdrawable as cash (food-only, §4.15).
    function mintFoodOnly(address user, uint256 amountKobo, bytes32 nonce)
        external
        onlyRole(RECEIPT_MIRROR_ROLE)
    {
        require(user != address(0), "zero user");
        require(amountKobo > 0, "zero amount");
        _consumeNonce(nonce);
        wallets[user].foodOnly += amountKobo;
        totalCredited += amountKobo;
        totalBalance += amountKobo;
        emit FoodOnlyMinted(user, amountKobo, nonce);
    }

    /// @notice debits the caller's available balance; 90% -> foodPool, 10% -> pendingFee.
    /// (Agent autopay via PolicyAdapter session keys is wired the same way as EscrowVault.)
    function markBoxes(uint256 amountKobo) external {
        Wallet storage w = wallets[msg.sender];
        require(amountKobo > 0, "zero amount");
        require(w.available >= amountKobo, "insufficient");
        w.available -= amountKobo;
        uint256 food = (amountKobo * FOOD_BPS) / BPS;
        uint256 fee = amountKobo - food;
        w.foodPool += food;
        w.pendingFee += fee;
        emit BoxesMarked(msg.sender, amountKobo, food, fee);
    }

    /// @notice dispatch a funded unit: foodPool -> supplier payout, proportional fee -> treasury.
    function dispatch(address user, uint256 foodAmount) external onlyRole(DISPATCHER_ROLE) {
        Wallet storage w = wallets[user];
        require(foodAmount > 0, "zero amount");
        require(w.foodPool >= foodAmount, "insufficient pool");
        uint256 fee = (foodAmount * FEE_BPS) / FOOD_BPS;
        require(w.pendingFee >= fee, "insufficient fee");
        w.foodPool -= foodAmount;
        w.pendingFee -= fee;
        totalPaidOut += foodAmount;
        totalTreasury += fee;
        totalBalance -= (foodAmount + fee);
        emit Dispatched(user, foodAmount, fee);
    }

    /// @notice pause/refund: returns all unused cash-equivalent balances (including the
    /// pending fee). `foodOnly` is NOT returned as cash — it stays food-only (§4.15).
    function refund() external {
        Wallet storage w = wallets[msg.sender];
        uint256 refundAmount = w.available + w.foodPool + w.pendingFee;
        w.available = 0;
        w.foodPool = 0;
        w.pendingFee = 0;
        totalRefunded += refundAmount;
        totalBalance -= refundAmount;
        emit Refunded(msg.sender, refundAmount);
    }

    function balanceOf(address user)
        external
        view
        returns (uint256 available, uint256 foodPool, uint256 foodOnly, uint256 pendingFee)
    {
        Wallet storage w = wallets[user];
        return (w.available, w.foodPool, w.foodOnly, w.pendingFee);
    }

    /// @dev conservation: money in == accounted, always.
    function conserved() external view returns (bool) {
        return totalCredited == totalBalance + totalTreasury + totalPaidOut + totalRefunded;
    }
}
