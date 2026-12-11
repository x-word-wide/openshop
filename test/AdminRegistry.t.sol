// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AdminRegistry} from "../src/AdminRegistry.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {ProtocolConfig} from "../src/ProtocolConfig.sol";

/// @notice Tests for the central admin registry (docs/GAPS.md §4).
contract AdminRegistryTest is Test {
    AdminRegistry internal registry;
    KYCRegistry internal kyc;
    ProtocolConfig internal cfg;

    address internal constant ADMIN = address(0xAD41);
    address internal constant VERIFIER = address(0xBEEF1);
    address internal constant STRANGER = address(0xDEAD);

    bytes32 internal constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");
    bytes32 internal constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");
    bytes32 internal constant MINTER_ROLE = keccak256("MINTER_ROLE");

    function setUp() public {
        // The test contract acts as the deployer/super-admin for the registry.
        registry = new AdminRegistry(address(this));
        kyc = new KYCRegistry(address(this));
        cfg = new ProtocolConfig(address(this));
        // Deploy-script pattern: hand DEFAULT_ADMIN_ROLE on managed contracts to the
        // registry so it can act as their admin on the admins' behalf.
        kyc.grantRole(kyc.DEFAULT_ADMIN_ROLE(), address(registry));
        cfg.grantRole(cfg.DEFAULT_ADMIN_ROLE(), address(registry));
    }

    // ---------------------------------------------------------------- registration

    function test_constructorGrantsSuperAdmin() public {
        assertTrue(registry.hasRole(registry.SUPER_ADMIN_ROLE(), address(this)));
        assertTrue(registry.hasRole(registry.DEFAULT_ADMIN_ROLE(), address(this)));
        assertFalse(registry.hasRole(registry.ADMIN_ROLE(), address(this)));
    }

    function test_registerAndUnregister() public {
        registry.register(address(kyc), true);
        (bool registered, bool whitelisted) = registry.managed(address(kyc));
        assertTrue(registered);
        assertTrue(whitelisted);

        registry.unregister(address(kyc));
        (registered, whitelisted) = registry.managed(address(kyc));
        assertFalse(registered);
        assertFalse(whitelisted);
    }

    function test_registerReverts() public {
        vm.expectRevert("zero address");
        registry.register(address(0), true);

        registry.register(address(kyc), true);
        vm.expectRevert("already registered");
        registry.register(address(kyc), true);

        vm.expectRevert("not registered");
        registry.unregister(address(cfg));
    }

    function test_registerOnlySuperAdmin() public {
        vm.prank(ADMIN);
        vm.expectRevert();
        registry.register(address(kyc), true);
    }

    // ---------------------------------------------------------------- whitelist

    function test_whitelistRoleFlow() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        assertTrue(registry.whitelisted(keccak256(abi.encode(address(kyc), VERIFIER_ROLE))));

        registry.unwhitelistRole(address(kyc), VERIFIER_ROLE);
        assertFalse(registry.whitelisted(keccak256(abi.encode(address(kyc), VERIFIER_ROLE))));
    }

    function test_whitelistReverts() public {
        vm.expectRevert("not registered");
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);

        registry.register(address(kyc), true);
        bytes32 defaultAdmin = registry.DEFAULT_ADMIN_ROLE();
        vm.expectRevert("cannot whitelist DEFAULT_ADMIN_ROLE");
        registry.whitelistRole(address(kyc), defaultAdmin);
    }

    // ---------------------------------------------------------------- role management

    function test_adminGrantsWhitelistedRole() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);

        vm.prank(ADMIN);
        registry.grantRoleOn(address(kyc), VERIFIER_ROLE, VERIFIER);
        assertTrue(kyc.hasRole(VERIFIER_ROLE, VERIFIER));

        vm.prank(ADMIN);
        registry.revokeRoleOn(address(kyc), VERIFIER_ROLE, VERIFIER);
        assertFalse(kyc.hasRole(VERIFIER_ROLE, VERIFIER));
    }

    function test_adminCannotTouchNonWhitelistedRole() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);

        vm.prank(ADMIN);
        vm.expectRevert("role not whitelisted");
        registry.grantRoleOn(address(kyc), MINTER_ROLE, VERIFIER);
    }

    function test_adminCannotTouchUnmanagedContract() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);

        vm.prank(ADMIN);
        vm.expectRevert("not registered");
        registry.grantRoleOn(address(cfg), OPERATOR_ROLE, VERIFIER);
    }

    function test_grantRoleOnReverts() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);

        vm.prank(ADMIN);
        vm.expectRevert("zero account");
        registry.grantRoleOn(address(kyc), VERIFIER_ROLE, address(0));

        vm.prank(STRANGER);
        vm.expectRevert();
        registry.grantRoleOn(address(kyc), VERIFIER_ROLE, VERIFIER);
    }

    function test_superAdminEscapeHatch() public {
        registry.register(address(kyc), true);
        // MINTER_ROLE is NOT whitelisted, but SUPER_ADMIN can still grant it.
        registry.grantRoleOnAsSuper(address(kyc), MINTER_ROLE, VERIFIER);
        assertTrue(kyc.hasRole(MINTER_ROLE, VERIFIER));

        registry.revokeRoleOnAsSuper(address(kyc), MINTER_ROLE, VERIFIER);
        assertFalse(kyc.hasRole(MINTER_ROLE, VERIFIER));

        vm.prank(ADMIN);
        vm.expectRevert();
        registry.grantRoleOnAsSuper(address(kyc), MINTER_ROLE, VERIFIER);
    }

    // ---------------------------------------------------------------- end-to-end

    /// @dev The real flow: an ADMIN_ROLE holder grants VERIFIER_ROLE on KYCRegistry
    /// through the registry, and the new verifier can immediately verify a customer.
    function test_endToEndVerifierGrant() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);

        vm.prank(ADMIN);
        registry.grantRoleOn(address(kyc), VERIFIER_ROLE, VERIFIER);

        vm.prank(VERIFIER);
        kyc.setKyc(keccak256("customer"), 2, bytes2("NG"));
        assertTrue(kyc.isVerified(keccak256("customer")));
    }

    /// @dev Unregistering cuts off role management even if the role stays whitelisted.
    function test_unregisterBlocksRoleManagement() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);
        registry.unregister(address(kyc));

        vm.prank(ADMIN);
        vm.expectRevert("not registered");
        registry.grantRoleOn(address(kyc), VERIFIER_ROLE, VERIFIER);
    }

    // ---------------------------------------------------------------- canManage view

    function test_canManage() public {
        registry.register(address(kyc), true);
        registry.whitelistRole(address(kyc), VERIFIER_ROLE);
        registry.grantRole(registry.ADMIN_ROLE(), ADMIN);

        assertTrue(registry.canManage(ADMIN, address(kyc), VERIFIER_ROLE));
        assertFalse(registry.canManage(ADMIN, address(kyc), MINTER_ROLE));
        assertFalse(registry.canManage(STRANGER, address(kyc), VERIFIER_ROLE));
        assertFalse(registry.canManage(ADMIN, address(cfg), OPERATOR_ROLE));
    }
}
