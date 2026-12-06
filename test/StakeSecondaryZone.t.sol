// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StakeTradePolicy} from "../src/StakeTradePolicy.sol";
import {StakeSecondaryZone} from "../src/StakeSecondaryZone.sol";
import {
    ISeaportZone,
    ZoneParameters,
    SpentItem,
    ReceivedItem,
    ItemType
} from "../src/interfaces/ISeaportZone.sol";

/// Tests the Stake secondary-trading Seaport Zone (§4.7) without the full Seaport contract:
/// `authorizeOrder`/`validateOrder` are external and take `ZoneParameters` calldata, so the
/// policy gate and magic values are exercised directly.
contract StakeSecondaryZoneTest is Test {
    StakeTradePolicy internal policy;
    StakeSecondaryZone internal zone;

    bytes32 internal constant MKT = keccak256("market-1");
    address internal constant CTF = address(0xCAFE);
    uint256 internal constant YES_POS = 1;
    uint256 internal constant NO_POS = 2;
    address internal constant SEAPORT = address(0x1234);
    address internal constant SUBJECT = address(0xBEEF);
    address internal constant BUYER = address(0x1111);
    address internal constant SELLER = address(0x2222);

    function setUp() public {
        policy = new StakeTradePolicy();
        zone = new StakeSecondaryZone(policy, SEAPORT);
        policy.configureMarket(MKT, SUBJECT, 100 ether); // cap 100
        zone.linkMarket(MKT, CTF, YES_POS, NO_POS, block.timestamp + 1 days);
        policy.grantRole(policy.RECORDER_ROLE(), address(zone));
    }

    /// Consideration-side fill: the recipient is the buyer acquiring `position`.
    function _buy(address recipient, uint256 position, uint256 amount)
        internal
        pure
        returns (ZoneParameters memory)
    {
        ReceivedItem[] memory consideration = new ReceivedItem[](1);
        consideration[0] = ReceivedItem({
            itemType: ItemType.ERC1155,
            token: CTF,
            identifier: position,
            amount: amount,
            recipient: recipient
        });
        return _params(new SpentItem[](0), consideration);
    }

    /// Offer-side fill: the offerer sells `position`; the fulfiller is the buyer.
    function _sell(uint256 position, uint256 amount) internal pure returns (ZoneParameters memory) {
        SpentItem[] memory offer = new SpentItem[](1);
        offer[0] = SpentItem({itemType: ItemType.ERC1155, token: CTF, identifier: position, amount: amount});
        ReceivedItem[] memory consideration = new ReceivedItem[](0);
        return _params(offer, consideration);
    }

    function _params(SpentItem[] memory offer, ReceivedItem[] memory consideration)
        internal
        pure
        returns (ZoneParameters memory)
    {
        return
            ZoneParameters({
                orderHash: bytes32(0),
                fulfiller: BUYER,
                offerer: SELLER,
                offer: offer,
                consideration: consideration,
                extraData: "",
                orderHashes: new bytes32[](0),
                startTime: 0,
                endTime: 0,
                zoneHash: bytes32(0)
            });
    }

    // ---------------------------------------------------------------- magic values

    function test_authorizeOrder_returnsMagic() public {
        vm.prank(SEAPORT);
        assertEq(zone.authorizeOrder(_buy(BUYER, YES_POS, 10 ether)), ISeaportZone.authorizeOrder.selector);
    }

    function test_validateOrder_returnsMagic() public {
        vm.prank(SEAPORT);
        assertEq(zone.validateOrder(_buy(BUYER, YES_POS, 10 ether)), ISeaportZone.validateOrder.selector);
    }

    function test_revertsWhenNotSeaport() public {
        vm.expectRevert(StakeSecondaryZone.NotSeaport.selector);
        zone.validateOrder(_buy(BUYER, YES_POS, 10 ether));
    }

    // ---------------------------------------------------------------- policy gate

    function test_subjectCannotBuyNo() public {
        vm.prank(SEAPORT);
        vm.expectRevert(); // PolicyDenied(bytes32,address)
        zone.authorizeOrder(_buy(SUBJECT, NO_POS, 1 ether));
    }

    function test_bannedBuyer_reverts() public {
        policy.setBanned(BUYER, true);
        vm.prank(SEAPORT);
        vm.expectRevert(); // PolicyDenied(bytes32,address)
        zone.authorizeOrder(_buy(BUYER, YES_POS, 1 ether));
    }

    function test_bannedSeller_reverts() public {
        policy.setBanned(SELLER, true);
        vm.prank(SEAPORT);
        vm.expectRevert(); // PolicyDenied(bytes32,address)
        zone.authorizeOrder(_sell(YES_POS, 1 ether));
    }

    function test_overCap_reverts() public {
        policy.adjustPosition(MKT, BUYER, int256(95 ether));
        vm.prank(SEAPORT);
        vm.expectRevert(); // PolicyDenied(bytes32,address)
        zone.authorizeOrder(_buy(BUYER, YES_POS, 10 ether)); // 95 + 10 > 100
    }

    function test_periodEnd_reverts() public {
        vm.warp(block.timestamp + 2 days);
        vm.prank(SEAPORT);
        vm.expectRevert(); // PolicyDenied(bytes32,address)
        zone.authorizeOrder(_buy(BUYER, YES_POS, 1 ether));
    }

    function test_unregisteredItem_ignored() public {
        // A token that isn't a registered outcome position passes the gate.
        vm.prank(SEAPORT);
        zone.authorizeOrder(_buy(BUYER, 0xDEAD, 1 ether));
    }

    // ---------------------------------------------------------------- commit

    function test_validateOrder_commitsBuyerPosition() public {
        vm.prank(SEAPORT);
        zone.validateOrder(_buy(BUYER, YES_POS, 10 ether));
        assertEq(policy.positionOf(MKT, BUYER), 10 ether);
    }

    function test_validateOrder_disposesSellerPosition() public {
        // Seed the seller's position, then sell some of it via an offer-side fill.
        policy.adjustPosition(MKT, SELLER, int256(40 ether));
        vm.prank(SEAPORT);
        zone.validateOrder(_sell(YES_POS, 15 ether));
        assertEq(policy.positionOf(MKT, SELLER), 25 ether);
    }

    // ---------------------------------------------------------------- metadata

    function test_metadata_and_supportsInterface() public view {
        (string memory name, ) = zone.getSeaportMetadata();
        assertEq(name, "OpenShop Stake Secondary Zone");
        assertTrue(zone.supportsInterface(type(ISeaportZone).interfaceId));
        assertTrue(zone.supportsInterface(0x01ffc9a7)); // ERC-165
    }
}
