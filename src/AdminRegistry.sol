// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "openzeppelin-contracts/contracts/access/AccessControl.sol";
import {IERC165} from "openzeppelin-contracts/contracts/utils/introspection/IERC165.sol";

/// @notice Central admin registry for the OpenShop protocol (docs/GAPS.md §4).
///
/// The protocol's contracts already use OpenZeppelin AccessControl with per-contract
/// DEFAULT_ADMIN_ROLE holders (the deployer). This registry adds a management layer on
/// top WITHOUT replacing any of that:
///
///  - `SUPER_ADMIN_ROLE` manages the registry itself: grants/revokes `ADMIN_ROLE`,
///    registers/unregisters managed contracts, and whitelists which (contract, role)
///    pairs admins may touch.
///  - `ADMIN_ROLE` holders may grant/revoke whitelisted roles on managed contracts.
///    The registry holds `DEFAULT_ADMIN_ROLE` on each managed contract (granted at
///    registration), so it can act as the admin of those contracts on the admins'
///    behalf — the deployer keeps direct control and can renounce later.
///
/// The whitelist is the safety rail: an ADMIN_ROLE holder can only move roles that a
/// SUPER_ADMIN explicitly marked as admin-manageable (e.g. VERIFIER_ROLE on KYCRegistry,
/// OPERATOR_ROLE on ProtocolConfig), never DEFAULT_ADMIN_ROLE itself or roles that
/// belong to other systems (MINTER_ROLE, RECEIPT_MIRROR_ROLE, ...).
///
/// Events are emitted for every state change so off-chain services (services/admin) and
/// indexers can mirror the registry.
contract AdminRegistry is AccessControl {
    bytes32 public constant SUPER_ADMIN_ROLE = keccak256("SUPER_ADMIN_ROLE");
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");

    struct ManagedInfo {
        bool registered; // contract is under admin management
        bool roleWhitelisted; // ADMIN_ROLE may grant/revoke roles on it
    }

    mapping(address => ManagedInfo) public managed; // contract -> info
    mapping(bytes32 => bool) public whitelisted; // keccak256(contract, role) -> whitelisted

    event ContractRegistered(address indexed contract_, bool roleWhitelisted);
    event ContractUnregistered(address indexed contract_);
    event RoleWhitelisted(address indexed contract_, bytes32 indexed role);
    event RoleUnwhitelisted(address indexed contract_, bytes32 indexed role);
    event RoleGrantedOn(address indexed contract_, bytes32 indexed role, address indexed account, address by);
    event RoleRevokedOn(address indexed contract_, bytes32 indexed role, address indexed account, address by);

    constructor(address superAdmin) {
        _grantRole(SUPER_ADMIN_ROLE, superAdmin);
        _grantRole(DEFAULT_ADMIN_ROLE, superAdmin);
    }

    /// @notice Register a contract for admin management. The registry must already hold
    /// DEFAULT_ADMIN_ROLE on it (granted by the deploy script). `roleWhitelisted` marks
    /// the contract as safe for ADMIN_ROLE holders to manage roles on.
    function register(address contract_, bool roleWhitelisted) external onlyRole(SUPER_ADMIN_ROLE) {
        require(contract_ != address(0), "zero address");
        require(!managed[contract_].registered, "already registered");
        managed[contract_] = ManagedInfo(true, roleWhitelisted);
        emit ContractRegistered(contract_, roleWhitelisted);
    }

    function unregister(address contract_) external onlyRole(SUPER_ADMIN_ROLE) {
        require(managed[contract_].registered, "not registered");
        managed[contract_] = ManagedInfo(false, false);
        emit ContractUnregistered(contract_);
    }

    /// @notice Whitelist a (contract, role) pair so ADMIN_ROLE holders may grant/revoke it.
    function whitelistRole(address contract_, bytes32 role) external onlyRole(SUPER_ADMIN_ROLE) {
        require(managed[contract_].registered, "not registered");
        require(role != DEFAULT_ADMIN_ROLE, "cannot whitelist DEFAULT_ADMIN_ROLE");
        whitelisted[keccak256(abi.encode(contract_, role))] = true;
        emit RoleWhitelisted(contract_, role);
    }

    function unwhitelistRole(address contract_, bytes32 role) external onlyRole(SUPER_ADMIN_ROLE) {
        require(managed[contract_].registered, "not registered");
        whitelisted[keccak256(abi.encode(contract_, role))] = false;
        emit RoleUnwhitelisted(contract_, role);
    }

    /// @notice Grant a whitelisted role on a managed contract. Callable by ADMIN_ROLE.
    function grantRoleOn(address contract_, bytes32 role, address account) external onlyRole(ADMIN_ROLE) {
        _grantOn(contract_, role, account, msg.sender, true);
    }

    /// @notice Revoke a whitelisted role on a managed contract. Callable by ADMIN_ROLE.
    function revokeRoleOn(address contract_, bytes32 role, address account) external onlyRole(ADMIN_ROLE) {
        _revokeOn(contract_, role, account, msg.sender, true);
    }

    /// @notice SUPER_ADMIN escape hatch: grant/revoke ANY role on a managed contract
    /// (including roles not whitelisted), e.g. DEFAULT_ADMIN_ROLE handover.
    function grantRoleOnAsSuper(address contract_, bytes32 role, address account) external onlyRole(SUPER_ADMIN_ROLE) {
        _grantOn(contract_, role, account, msg.sender, false);
    }

    function revokeRoleOnAsSuper(address contract_, bytes32 role, address account) external onlyRole(SUPER_ADMIN_ROLE) {
        _revokeOn(contract_, role, account, msg.sender, false);
    }

    function _grantOn(address contract_, bytes32 role, address account, address by, bool requireWhitelist) internal {
        require(managed[contract_].registered, "not registered");
        require(account != address(0), "zero account");
        require(!requireWhitelist || whitelisted[keccak256(abi.encode(contract_, role))], "role not whitelisted");
        IAccessControlLike(contract_).grantRole(role, account);
        emit RoleGrantedOn(contract_, role, account, by);
    }

    function _revokeOn(address contract_, bytes32 role, address account, address by, bool requireWhitelist) internal {
        require(managed[contract_].registered, "not registered");
        require(!requireWhitelist || whitelisted[keccak256(abi.encode(contract_, role))], "role not whitelisted");
        IAccessControlLike(contract_).revokeRole(role, account);
        emit RoleRevokedOn(contract_, role, account, by);
    }

    /// @notice True if `account` may manage roles on `contract_` (ADMIN_ROLE + whitelisted).
    function canManage(address account, address contract_, bytes32 role) external view returns (bool) {
        return
            managed[contract_].registered &&
            managed[contract_].roleWhitelisted &&
            hasRole(ADMIN_ROLE, account) &&
            whitelisted[keccak256(abi.encode(contract_, role))];
    }

    /// @notice ERC-165 support check (AccessControl already implements it; kept explicit
    /// so integrators can rely on the interface id).
    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return super.supportsInterface(interfaceId) || interfaceId == type(IERC165).interfaceId;
    }
}

interface IAccessControlLike {
    function grantRole(bytes32 role, address account) external;
    function revokeRole(bytes32 role, address account) external;
}