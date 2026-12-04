// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "openzeppelin-contracts/contracts/utils/ReentrancyGuard.sol";

/// @notice OpenShop subscriptions / retainers (build plan §4.11) — recurring fulfilment
/// from one upfront-funded vault. Ports BuyChat's `partially_released` + subscription
/// cycle semantics to a book-entry kobo ledger (§4.32).
///
/// An agreement is funded for N cycles upfront (`amountPerCycle × cycleCount + protocolFee`)
/// with a `cycles[]` schedule. Each cycle: `PENDING → FULFILLED → RELEASED`, or auto-release
/// after its window. A dispute on one cycle freezes only that cycle's tranche.
///
/// Conservation invariant (§4.11): at every state,
///   `releasedAmount + (lockedAmount | refunded) + feeKept == fundedAmount`
/// where `releasedAmount = releasedCycles × amountPerCycle`. Buyer cancellation refunds the
/// unused cycles (fee kept); seller cancellation refunds everything not yet released
/// (fee included).
contract SubscriptionVault is AccessControl, ReentrancyGuard {
    uint256 public constant BPS = 10_000;
    uint256 public constant NO_DISPUTE = type(uint256).max;
    bytes32 public constant CREDITOR_ROLE = keccak256("CREDITOR_ROLE");
    bytes32 public constant RESOLVER_ROLE = keccak256("RESOLVER_ROLE");

    enum CycleStatus { PENDING, FULFILLED, RELEASED }
    enum SubStatus { NONE, FUNDED, CANCELLED, DISPUTED, RELEASED }

    struct Subscription {
        address buyer;
        address seller;
        uint256 amountPerCycle; // kobo
        uint256 cycleCount;
        uint256 protocolFee; // one-time, from the funded amount
        uint256 fundedAmount; // amountPerCycle * cycleCount + protocolFee
        uint256 autoReleaseWindow;
        uint256 releasedCycles; // count released
        uint256 refunded; // amount returned to the buyer (on cancellation)
        uint256 disputedCycle; // NO_DISPUTE = none
        bool feeRefunded; // seller-cancel refunds the fee
        SubStatus status;
        uint8 version;
    }

    mapping(bytes32 => Subscription) public subscriptions;
    mapping(bytes32 => mapping(uint256 => CycleStatus)) public cycleStatus;
    mapping(bytes32 => mapping(uint256 => uint256)) public cycleFulfilledAt;
    uint256 private _nonce;

    event SubscriptionCreated(bytes32 indexed subId, address indexed buyer, address indexed seller, uint256 fundedAmount);
    event CycleFulfilled(bytes32 indexed subId, uint256 cycle);
    event CycleReleased(bytes32 indexed subId, uint256 cycle);
    event SubscriptionCancelled(bytes32 indexed subId, uint256 refunded);
    event CycleDisputed(bytes32 indexed subId, uint256 cycle, bytes32 assertionId);
    event CycleResolved(bytes32 indexed subId, bool buyerWins);

    error NotParty();
    error BadState();
    error ZeroValue();
    error BadCycle();
    error Conservation();

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(CREDITOR_ROLE, admin);
        _grantRole(RESOLVER_ROLE, admin);
    }

    // ------------------------------------------------------------- lifecycle

    /// @dev Buyer creates + funds upfront (book-entry). feeBps is charged on the total
    /// cycle value.
    function createSubscription(
        address buyer,
        address seller,
        uint256 amountPerCycle,
        uint256 cycleCount,
        uint256 feeBps,
        uint256 autoReleaseWindow
    ) external returns (bytes32 subId) {
        if (buyer == address(0) || seller == address(0)) revert ZeroValue();
        require(msg.sender == buyer, "not buyer");
        require(buyer != seller, "same party");
        require(amountPerCycle > 0 && cycleCount > 0, "zero");
        require(feeBps < BPS, "fee >= 100%");

        uint256 cycleValue = amountPerCycle * cycleCount;
        uint256 protocolFee = (cycleValue * feeBps) / BPS;
        uint256 fundedAmount = cycleValue + protocolFee;

        subId = keccak256(abi.encodePacked(block.chainid, address(this), ++_nonce));
        Subscription storage s = subscriptions[subId];
        s.buyer = buyer;
        s.seller = seller;
        s.amountPerCycle = amountPerCycle;
        s.cycleCount = cycleCount;
        s.protocolFee = protocolFee;
        s.fundedAmount = fundedAmount;
        s.autoReleaseWindow = autoReleaseWindow;
        s.disputedCycle = NO_DISPUTE;
        s.status = SubStatus.FUNDED;
        emit SubscriptionCreated(subId, buyer, seller, fundedAmount);
    }

    /// @dev Seller fulfils a cycle (PENDING → FULFILLED).
    function fulfillCycle(bytes32 subId, uint256 cycle) external nonReentrant {
        Subscription storage s = subscriptions[subId];
        if (msg.sender != s.seller) revert NotParty();
        if (s.status != SubStatus.FUNDED) revert BadState();
        if (cycle >= s.cycleCount) revert BadCycle();
        if (cycleStatus[subId][cycle] != CycleStatus.PENDING) revert BadState();
        cycleStatus[subId][cycle] = CycleStatus.FULFILLED;
        cycleFulfilledAt[subId][cycle] = block.timestamp;
        s.version += 1;
        emit CycleFulfilled(subId, cycle);
    }

    /// @dev Buyer releases a fulfilled cycle (FULFILLED → RELEASED).
    function releaseCycle(bytes32 subId, uint256 cycle) external nonReentrant {
        Subscription storage s = subscriptions[subId];
        if (msg.sender != s.buyer) revert NotParty();
        if (s.status != SubStatus.FUNDED) revert BadState();
        if (cycle == s.disputedCycle) revert BadState(); // disputed cycle frozen
        if (cycleStatus[subId][cycle] != CycleStatus.FULFILLED) revert BadState();
        _releaseCycle(s, subId, cycle);
    }

    /// @dev Auto-release a fulfilled cycle after its window (buyer did not confirm).
    function autoReleaseCycle(bytes32 subId, uint256 cycle) external nonReentrant {
        Subscription storage s = subscriptions[subId];
        if (s.status != SubStatus.FUNDED) revert BadState();
        if (cycle == s.disputedCycle) revert BadState();
        if (cycleStatus[subId][cycle] != CycleStatus.FULFILLED) revert BadState();
        if (block.timestamp < cycleFulfilledAt[subId][cycle] + s.autoReleaseWindow) revert BadState();
        _releaseCycle(s, subId, cycle);
    }

    function _releaseCycle(Subscription storage s, bytes32 subId, uint256 cycle) internal {
        cycleStatus[subId][cycle] = CycleStatus.RELEASED;
        s.releasedCycles += 1;
        s.version += 1;
        if (s.releasedCycles == s.cycleCount) {
            s.status = SubStatus.RELEASED;
        }
        emit CycleReleased(subId, cycle);
    }

    // ------------------------------------------------------------- cancellation

    /// @dev Buyer cancels — unused cycles refunded, protocol fee kept.
    function cancel(bytes32 subId) external nonReentrant {
        Subscription storage s = subscriptions[subId];
        if (msg.sender != s.buyer) revert NotParty();
        if (s.status != SubStatus.FUNDED) revert BadState();
        s.refunded = (s.cycleCount - s.releasedCycles) * s.amountPerCycle;
        s.status = SubStatus.CANCELLED;
        s.version += 1;
        emit SubscriptionCancelled(subId, s.refunded);
    }

    /// @dev Seller cancels — full refund of everything not yet released (fee included).
    function sellerCancel(bytes32 subId) external nonReentrant {
        Subscription storage s = subscriptions[subId];
        if (msg.sender != s.seller) revert NotParty();
        if (s.status != SubStatus.FUNDED) revert BadState();
        uint256 releasedAmount = s.releasedCycles * s.amountPerCycle;
        s.refunded = s.fundedAmount - releasedAmount;
        s.feeRefunded = true;
        s.status = SubStatus.CANCELLED;
        s.version += 1;
        emit SubscriptionCancelled(subId, s.refunded);
    }

    // ------------------------------------------------------------- dispute

    /// @dev Dispute a single cycle — only that cycle's tranche is frozen; the subscription
    /// stays FUNDED so other cycles continue (§4.11 "freezes only that cycle's tranche").
    function raiseCycleDispute(bytes32 subId, uint256 cycle) external nonReentrant returns (bytes32 assertionId) {
        Subscription storage s = subscriptions[subId];
        if (msg.sender != s.buyer && msg.sender != s.seller) revert NotParty();
        if (s.status != SubStatus.FUNDED) revert BadState();
        if (cycle >= s.cycleCount) revert BadCycle();
        if (s.disputedCycle != NO_DISPUTE) revert BadState(); // one dispute at a time
        s.disputedCycle = cycle;
        s.version += 1;
        assertionId = keccak256(abi.encodePacked("assertion", subId, cycle, block.timestamp));
        emit CycleDisputed(subId, cycle, assertionId);
    }

    /// @dev Reference resolution (RESOLVER_ROLE). `buyerWins` refunds the disputed cycle's
    /// tranche to the buyer; otherwise the cycle releases to the seller.
    function resolveCycleDispute(bytes32 subId, bool buyerWins) external onlyRole(RESOLVER_ROLE) {
        Subscription storage s = subscriptions[subId];
        uint256 cycle = s.disputedCycle;
        if (cycle == NO_DISPUTE) revert BadState();
        if (buyerWins) {
            // refund just the disputed cycle's tranche to the buyer
            s.refunded += s.amountPerCycle;
            cycleStatus[subId][cycle] = CycleStatus.RELEASED; // consumed
        } else {
            _releaseCycle(s, subId, cycle);
        }
        s.disputedCycle = NO_DISPUTE;
        s.version += 1;
        emit CycleResolved(subId, buyerWins);
    }

    // ------------------------------------------------------------- views

    function statusOf(bytes32 subId) external view returns (SubStatus) {
        return subscriptions[subId].status;
    }

    function getSubscription(bytes32 subId) external view returns (Subscription memory) {
        return subscriptions[subId];
    }

    function releasedAmountOf(bytes32 subId) external view returns (uint256) {
        Subscription storage s = subscriptions[subId];
        return s.releasedCycles * s.amountPerCycle;
    }

    /// @dev Exact conservation at every state: released + refunded + locked + feeKept
    /// == fundedAmount.
    function conservationHolds(bytes32 subId) external view returns (bool) {
        Subscription storage s = subscriptions[subId];
        uint256 releasedAmount = s.releasedCycles * s.amountPerCycle;
        uint256 feeKept = s.feeRefunded ? 0 : s.protocolFee;
        if (s.status == SubStatus.CANCELLED || s.status == SubStatus.RELEASED) {
            return releasedAmount + s.refunded + feeKept == s.fundedAmount;
        }
        // intermediate (FUNDED/DISPUTED): account for dispute-refunded cycles in `locked`
        uint256 refundedCycles = s.refunded / s.amountPerCycle;
        uint256 lockedAmount = (s.cycleCount - s.releasedCycles - refundedCycles) * s.amountPerCycle;
        return releasedAmount + s.refunded + lockedAmount + feeKept == s.fundedAmount;
    }
}
