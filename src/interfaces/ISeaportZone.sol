// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Narrow Seaport 1.6 Zone interface (build plan L0: "call via narrow interfaces —
/// never copy, fork or redeploy"). Only the ABI surface a Zone must implement is defined
/// here; the struct layouts match `seaport-types` v1.6 exactly (ConsiderationStructs.sol /
/// ConsiderationEnums.sol). The canonical Seaport 1.6 deployment is
/// `0x0000000000000068F116a894984e2DB1123eB395`.
///
/// ⚠️ If these layouts ever drift from Seaport's, the function selectors change and Seaport
/// rejects every order. The audit step must `cast`-verify the struct ABI against the
/// published Seaport 1.6 artifacts (docs/DEPENDENCIES.md).

enum ItemType {
    NATIVE, // 0
    ERC20, // 1
    ERC721, // 2
    ERC1155, // 3
    ERC721_WITH_CRITERIA, // 4
    ERC1155_WITH_CRITERIA // 5
}

struct SpentItem {
    ItemType itemType;
    address token;
    uint256 identifier;
    uint256 amount;
}

struct ReceivedItem {
    ItemType itemType;
    address token;
    uint256 identifier;
    uint256 amount;
    address recipient;
}

struct ZoneParameters {
    bytes32 orderHash;
    address fulfiller;
    address offerer;
    SpentItem[] offer;
    ReceivedItem[] consideration;
    bytes extraData;
    bytes32[] orderHashes;
    uint256 startTime;
    uint256 endTime;
    bytes32 zoneHash;
}

struct Schema {
    uint256 id;
    bytes metadata;
}

interface ISeaportZone {
    /// Pre-transfer hook: reject the order by reverting (or return a non-magic value).
    function authorizeOrder(ZoneParameters calldata zoneParameters)
        external
        returns (bytes4 authorizeOrderMagicValue);

    /// Post-transfer hook: return the magic value to accept; revert to reject.
    function validateOrder(ZoneParameters calldata zoneParameters)
        external
        returns (bytes4 validateOrderMagicValue);

    function getSeaportMetadata() external view returns (string memory name, Schema[] memory schemas);

    function supportsInterface(bytes4 interfaceId) external view returns (bool);
}
