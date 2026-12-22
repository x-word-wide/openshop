// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";

/// @notice OpenShop Stake secondary-trading policy + redemption backstop (build plan
/// §4.7 "Secondary trading" — the policy gate a Seaport Zone consults at fill time, and
/// the backstop that blocks settlement). Holds/moves no funds — pure authorisation.
///
/// Locked rules (§4.7):
///  - caps follow the token (a per-market position cap per trader), not the original buyer;
///  - the subject may hold YES only, and ≤5% of the market's volume;
///  - no trades at/after `periodEnd` (the final-24h freeze);
///  - banned / related identities cannot trade OR redeem (the jail, §4.10);
///  - redemption backstop: a position above cap, or held by a banned identity, does not settle.
contract StakeTradePolicy is AccessControl {
    struct Market {
        address subject;
        uint256 cap; // per-trader position cap (outcome-token units)
        uint256 totalVolume; // cumulative volume (for the subject ≤5% rule)
    }

    mapping(bytes32 => Market) public markets;
    mapping(bytes32 => mapping(address => uint256)) public positionOf; // market -> trader -> position
    mapping(address => bool) public banned; // jail / related-account blocks (§4.10)

    /// @dev The Seaport Zone holds this role to commit positions post-fill (§4.7).
    bytes32 public constant RECORDER_ROLE = keccak256("RECORDER_ROLE");

    event MarketConfigured(bytes32 indexed marketId, address subject, uint256 cap);
    event Banned(address indexed account, bool banned);

    error NotConfigured();

    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(RECORDER_ROLE, msg.sender);
    }

    function configureMarket(bytes32 marketId, address subject, uint256 cap) external onlyRole(DEFAULT_ADMIN_ROLE) {
        markets[marketId] = Market(subject, cap, 0);
        emit MarketConfigured(marketId, subject, cap);
    }

    function setBanned(address account, bool isBanned) external onlyRole(DEFAULT_ADMIN_ROLE) {
        banned[account] = isBanned;
        emit Banned(account, isBanned);
    }

    function recordPosition(bytes32 marketId, address trader, uint256 amount) external onlyRole(RECORDER_ROLE) {
        adjustPosition(marketId, trader, int256(amount));
    }

    /// @dev Signed position adjustment (RECORDER_ROLE — the Seaport Zone commits buys/sells).
    /// Positive deltas accumulate volume (the subject ≤5% denominator); negative deltas
    /// clamp at zero (a seller never goes negative).
    function adjustPosition(bytes32 marketId, address trader, int256 delta) public onlyRole(RECORDER_ROLE) {
        Market storage m = markets[marketId];
        if (m.cap == 0) revert NotConfigured();
        if (m.subject == address(0)) revert NotConfigured(); // market not properly configured
        
        if (delta >= 0) {
            positionOf[marketId][trader] += uint256(delta);
            m.totalVolume += uint256(delta);
        } else {
            uint256 d = uint256(-delta);
            if (positionOf[marketId][trader] > d) positionOf[marketId][trader] -= d;
            else positionOf[marketId][trader] = 0;
        }
    }

    /// @dev Trade gate (§4.7) — called at fill time by the Seaport Zone.
    function canTrade(
        bytes32 marketId,
        address trader,
        bool direction,
        uint256 amount,
        uint256 periodEnd
    ) external view returns (bool) {
        Market storage m = markets[marketId];
        if (m.cap == 0) return false; // not configured
        if (banned[trader]) return false;
        if (block.timestamp >= periodEnd) return false; // final-24h freeze

        if (trader == m.subject) {
            if (!direction) return false; // subject YES-only
            // subject ≤5% of cumulative volume (their position, not a single trade)
            if (positionOf[marketId][trader] + amount > (m.totalVolume * 5) / 100) return false;
        }

        if (positionOf[marketId][trader] + amount > m.cap) return false; // cap follows the token
        return true;
    }

    /// @dev Redemption backstop (§4.7) — banned / over-cap positions do not settle.
    function canRedeem(bytes32 marketId, address trader) external view returns (bool) {
        Market storage m = markets[marketId];
        if (m.cap == 0) return false;
        if (banned[trader]) return false;
        if (positionOf[marketId][trader] > m.cap) return false; // caps follow the token
        return true;
    }
}
