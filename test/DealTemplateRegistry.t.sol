// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ConditionGate} from "../src/lib/ConditionGate.sol";
import {DealTemplateRegistry} from "../src/DealTemplateRegistry.sol";

contract DealTemplateRegistryTest is Test {
    DealTemplateRegistry internal registry;
    address internal guardian = address(0xA11CE);
    bytes32 internal constant TPL = keccak256("rental");

    function setUp() public {
        registry = new DealTemplateRegistry(guardian);
    }

    // ------------------------------------------------------------- ConditionGate

    function test_timeReached() public pure {
        ConditionGate.Condition memory c = ConditionGate.Condition({
            conditionType: ConditionGate.ConditionType.TIME_REACHED,
            arg1: bytes32(uint256(1000)),
            arg2: bytes32(0)
        });
        assertTrue(ConditionGate.evaluate(c, "", 1000));
        assertFalse(ConditionGate.evaluate(c, "", 999));
    }

    function test_proofHashMatches() public pure {
        ConditionGate.Condition memory c = ConditionGate.Condition({
            conditionType: ConditionGate.ConditionType.PROOF_HASH_MATCHES,
            arg1: keccak256("secret"),
            arg2: bytes32(0)
        });
        assertTrue(ConditionGate.evaluate(c, "secret", 0));
        assertFalse(ConditionGate.evaluate(c, "wrong", 0));
    }

    function test_autoReleaseAfterWindow() public pure {
        ConditionGate.Condition memory c = ConditionGate.Condition({
            conditionType: ConditionGate.ConditionType.AUTO_RELEASE_AFTER_WINDOW,
            arg1: bytes32(uint256(1000)), // window start
            arg2: bytes32(uint256(7 days)) // window duration
        });
        assertTrue(ConditionGate.evaluate(c, "", 1000 + 7 days));
        assertFalse(ConditionGate.evaluate(c, "", 1000 + 7 days - 1));
    }

    function test_evaluateAll_isAnd() public pure {
        ConditionGate.Condition[] memory cs = new ConditionGate.Condition[](2);
        cs[0] = ConditionGate.Condition(ConditionGate.ConditionType.TIME_REACHED, bytes32(uint256(1000)), bytes32(0));
        cs[1] = ConditionGate.Condition(ConditionGate.ConditionType.PROOF_HASH_MATCHES, keccak256("secret"), bytes32(0));
        assertTrue(ConditionGate.evaluateAll(cs, "secret", 1000));
        assertFalse(ConditionGate.evaluateAll(cs, "wrong", 1000)); // one condition fails
    }

    // ------------------------------------------------------------- template registry

    function _register(bool audited) internal {
        ConditionGate.Condition[] memory cs = new ConditionGate.Condition[](1);
        cs[0] = ConditionGate.Condition(ConditionGate.ConditionType.TIME_REACHED, bytes32(uint256(1000)), bytes32(0));
        vm.prank(guardian);
        registry.registerTemplate(TPL, cs, audited);
    }

    function test_registerTemplate() public {
        _register(true);
        assertEq(registry.conditionCount(TPL), 1);
        assertFalse(registry.isActive(TPL));
    }

    function test_activate_requiresAudit() public {
        _register(false); // not audited
        vm.prank(guardian);
        vm.expectRevert(DealTemplateRegistry.NotAudited.selector);
        registry.proposeActivation(TPL); // audit gate fires on propose
    }

    function test_activate_requiresTimelock() public {
        _register(true);
        vm.prank(guardian);
        registry.proposeActivation(TPL);
        // before the timelock
        vm.prank(guardian);
        vm.expectRevert(DealTemplateRegistry.TimelockNotElapsed.selector);
        registry.activate(TPL);
    }

    function test_activate_afterTimelock() public {
        _register(true);
        vm.prank(guardian);
        registry.proposeActivation(TPL);
        vm.warp(block.timestamp + registry.activationDelay() + 1);
        vm.prank(guardian);
        registry.activate(TPL);
        assertTrue(registry.isActive(TPL));
    }

    function test_deactivate() public {
        _register(true);
        vm.prank(guardian);
        registry.proposeActivation(TPL);
        vm.warp(block.timestamp + registry.activationDelay() + 1);
        vm.prank(guardian);
        registry.activate(TPL);
        vm.prank(guardian);
        registry.deactivate(TPL);
        assertFalse(registry.isActive(TPL));
    }

    function test_register_onlyGuardian() public {
        ConditionGate.Condition[] memory cs = new ConditionGate.Condition[](0);
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        registry.registerTemplate(TPL, cs, true);
    }
}
