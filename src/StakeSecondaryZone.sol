// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {StakeTradePolicy} from "./StakeTradePolicy.sol";
import {ISeaportZone, ZoneParameters, Schema} from "./interfaces/ISeaportZone.sol";

/// @notice Seaport 1.6 Zone enforcing OpenShop's Stake secondary-trading policy (build plan
/// §4.7 "Secondary trading"). At fill time Seaport calls `authorizeOrder` (pre-transfer) and
/// `validateOrder` (post-transfer); both consult `StakeTradePolicy.canTrade`, and
/// `validateOrder` commits positions so caps follow the token across partial fills.
///
/// This contract holds/moves no funds — pure authorisation. It is a REFERENCE
/// implementation: the build plan gates secondary trading behind counsel clearance (§4.7
/// "post-counsel") and a separate audit. The Zone only validates orders whose outcome
/// positions are registered via `linkMarket`; unregistered items are ignored.
contract StakeSecondaryZone is AccessControl, ISeaportZone {
    StakeTradePolicy public immutable policy;
    address public immutable seaport;

    struct MarketLink {
        address token; // Gnosis CTF ERC-1155
        uint256 yesPosition; // YES outcome position id
        uint256 noPosition; // NO outcome position id
        uint256 periodEnd; // final-24h freeze cutoff (§4.7)
    }

    mapping(bytes32 => MarketLink) public links;
    mapping(address => mapping(uint256 => bytes32)) public positionToMarket;
    mapping(address => mapping(uint256 => bool)) public positionIsYes;

    error NotSeaport();
    error PolicyDenied(bytes32 marketId, address trader);

    constructor(StakeTradePolicy policy_, address seaport_) {
        policy = policy_;
        seaport = seaport_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /// @dev Register a market's two outcome positions (admin). `periodEnd` is the cutoff.
    function linkMarket(
        bytes32 marketId,
        address token,
        uint256 yesPosition,
        uint256 noPosition,
        uint256 periodEnd
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        require(token != address(0), "zero token");
        links[marketId] = MarketLink(token, yesPosition, noPosition, periodEnd);
        positionToMarket[token][yesPosition] = marketId;
        positionToMarket[token][noPosition] = marketId;
        positionIsYes[token][yesPosition] = true;
        positionIsYes[token][noPosition] = false;
    }

    function unlinkMarket(bytes32 marketId) external onlyRole(DEFAULT_ADMIN_ROLE) {
        MarketLink memory l = links[marketId];
        delete positionToMarket[l.token][l.yesPosition];
        delete positionToMarket[l.token][l.noPosition];
        delete links[marketId];
    }

    /// @dev Pre-transfer gate: reject unauthorized orders before any tokens move.
    function authorizeOrder(ZoneParameters calldata p) external returns (bytes4) {
        _onlySeaport();
        _gate(p);
        return this.authorizeOrder.selector;
    }

    /// @dev Post-transfer: re-gate and commit positions so caps accumulate.
    function validateOrder(ZoneParameters calldata p) external returns (bytes4) {
        _onlySeaport();
        _gate(p);
        _commit(p);
        return this.validateOrder.selector;
    }

    function getSeaportMetadata() external pure returns (string memory name, Schema[] memory schemas) {
        schemas = new Schema[](1);
        schemas[0].id = 3003;
        schemas[0].metadata = new bytes(0);
        name = "OpenShop Stake Secondary Zone";
    }

    function supportsInterface(bytes4 interfaceId) public view override(AccessControl, ISeaportZone) returns (bool) {
        return super.supportsInterface(interfaceId) || interfaceId == type(ISeaportZone).interfaceId;
    }

    // --------------------------------------------------------------- internals

    function _onlySeaport() internal view {
        if (msg.sender != seaport) revert NotSeaport();
    }

    /// @dev Policy gate. The seller must not be banned; every registered outcome-token
    /// transfer must pass `canTrade` for its buyer (offer → fulfiller, consideration →
    /// recipient).
    function _gate(ZoneParameters calldata p) internal view {
        if (policy.banned(p.offerer)) revert PolicyDenied(bytes32(0), p.offerer);
        for (uint256 i; i < p.offer.length; i++) {
            _check(p.offer[i].token, p.offer[i].identifier, p.offer[i].amount, p.fulfiller);
        }
        for (uint256 i; i < p.consideration.length; i++) {
            _check(
                p.consideration[i].token,
                p.consideration[i].identifier,
                p.consideration[i].amount,
                p.consideration[i].recipient
            );
        }
    }

    function _check(address token, uint256 positionId, uint256 amount, address trader) internal view {
        bytes32 marketId = positionToMarket[token][positionId];
        if (marketId == bytes32(0)) return; // not a registered outcome position — ignore
        MarketLink memory l = links[marketId];
        if (!policy.canTrade(marketId, trader, positionIsYes[token][positionId], amount, l.periodEnd)) {
            revert PolicyDenied(marketId, trader);
        }
    }

    /// @dev Commit positions: buyers accumulate (cap accounting), sellers dispose.
    function _commit(ZoneParameters calldata p) internal {
        for (uint256 i; i < p.offer.length; i++) {
            bytes32 marketId = positionToMarket[p.offer[i].token][p.offer[i].identifier];
            if (marketId == bytes32(0)) continue;
            // The offerer disposes these outcome tokens.
            policy.adjustPosition(marketId, p.offerer, -int256(p.offer[i].amount));
        }
        for (uint256 i; i < p.consideration.length; i++) {
            bytes32 marketId = positionToMarket[p.consideration[i].token][p.consideration[i].identifier];
            if (marketId == bytes32(0)) continue;
            // The recipient acquires these outcome tokens.
            policy.adjustPosition(marketId, p.consideration[i].recipient, int256(p.consideration[i].amount));
        }
    }
}
