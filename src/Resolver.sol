// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "openzeppelin-contracts/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";

/// @notice OpenShop username registry — @handles resolve to verifiable storefronts
/// (build plan §4.2). One handle per unique KYC nullifier. Handles are ERC-721.
/// Name normalization (lowercasing/trimming) is done by the minter before calling;
/// this contract enforces charset + length + one-per-nullifier + reserved names.
contract Resolver is ERC721, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    struct Handle {
        address account;
        bytes32 kycNullifier;
    }

    uint256 private _nextTokenId;
    mapping(bytes32 => Handle) public handles; // keccak256(name) -> handle
    mapping(bytes32 => bytes32) public nullifierToKey; // nullifier -> name key (one per nullifier)
    mapping(bytes32 => bool) public nameTaken; // name key -> taken
    mapping(bytes32 => bool) public reservedNames;
    mapping(bytes32 => bytes) public contenthashes; // name key -> IPFS contenthash (storefront)

    event HandleMinted(string indexed name, address indexed account, bytes32 key);
    event ContentHashSet(string indexed name, bytes32 key);

    constructor() ERC721("OpenShop Handle", "OSH") {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(MINTER_ROLE, msg.sender);
    }

    function mint(string calldata name, address account, bytes32 kycNullifier)
        external
        onlyRole(MINTER_ROLE)
        returns (bytes32 key)
    {
        require(kycNullifier != bytes32(0), "zero nullifier");
        require(account != address(0), "zero account");
        require(nullifierToKey[kycNullifier] == bytes32(0), "already has handle");

        uint256 len = bytes(name).length;
        require(len >= 3 && len <= 32, "name length");
        require(_isValidName(name), "invalid chars");

        key = keccak256(bytes(name));
        require(!nameTaken[key], "name taken");
        require(!reservedNames[key], "reserved");

        nameTaken[key] = true;
        nullifierToKey[kycNullifier] = key;
        handles[key] = Handle(account, kycNullifier);

        _mint(account, ++_nextTokenId);
        emit HandleMinted(name, account, key);
    }

    function reserveName(string calldata name) external onlyRole(DEFAULT_ADMIN_ROLE) {
        reservedNames[keccak256(bytes(name))] = true;
    }

    /// @notice set the IPFS contenthash (storefront) for a handle — build plan §4.2.
    /// Only the handle's account (or a minter) may set it.
    function setContentHash(string calldata name, bytes calldata contenthash) external {
        bytes32 key = keccak256(bytes(name));
        Handle storage h = handles[key];
        require(h.account != address(0), "unknown handle");
        require(msg.sender == h.account || hasRole(MINTER_ROLE, msg.sender), "not owner");
        contenthashes[key] = contenthash;
        emit ContentHashSet(name, key);
    }

    function contenthashOf(string calldata name) external view returns (bytes memory) {
        return contenthashes[keccak256(bytes(name))];
    }

    function resolve(string calldata name)
        external
        view
        returns (address account, bytes32 kycNullifier)
    {
        Handle storage h = handles[keccak256(bytes(name))];
        return (h.account, h.kycNullifier);
    }

    function accountOf(string calldata name) external view returns (address) {
        return handles[keccak256(bytes(name))].account;
    }

    function nullifierOf(string calldata name) external view returns (bytes32) {
        return handles[keccak256(bytes(name))].kycNullifier;
    }

    /// @dev only lowercase a-z, 0-9, underscore (name is normalized before minting).
    function _isValidName(string calldata name) internal pure returns (bool) {
        bytes memory b = bytes(name);
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x5f;
            if (!ok) return false;
        }
        return true;
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
