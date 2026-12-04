// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {JurisdictionEscalationManager} from "../src/JurisdictionEscalationManager.sol";

contract JurisdictionEscalationManagerTest is Test {
    JurisdictionEscalationManager internal mgr;

    address internal oov3 = address(0xA11CE); // the UMA OOv3
    address internal jurorA = address(0x1);
    address internal jurorB = address(0x2);
    address internal jurorC = address(0x3);
    bytes32 internal constant ASSERTION = keccak256("assertion-1");

    function setUp() public {
        mgr = new JurisdictionEscalationManager("NG", 3); // 3-juror threshold
        mgr.grantRole(mgr.OOV3_ROLE(), oov3);
        mgr.addJuror(jurorA);
        mgr.addJuror(jurorB);
        mgr.addJuror(jurorC);
    }

    function test_recordDispute_onlyOov3() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        mgr.assertionDisputedCallback(ASSERTION);

        vm.prank(oov3);
        mgr.assertionDisputedCallback(ASSERTION);
    }

    function test_vote_requiresJurorRole() public {
        vm.prank(oov3);
        mgr.assertionDisputedCallback(ASSERTION);

        vm.prank(address(0xDEAD));
        vm.expectRevert();
        mgr.vote(ASSERTION, true);
    }

    function test_vote_oncePerJuror() public {
        vm.prank(oov3);
        mgr.assertionDisputedCallback(ASSERTION);

        vm.prank(jurorA);
        mgr.vote(ASSERTION, true);
        vm.prank(jurorA);
        vm.expectRevert(JurisdictionEscalationManager.AlreadyVoted.selector);
        mgr.vote(ASSERTION, true);
    }

    function test_juryResolvesAtThreshold_majorityTruthful() public {
        vm.prank(oov3);
        mgr.assertionDisputedCallback(ASSERTION);

        vm.prank(jurorA);
        mgr.vote(ASSERTION, true);
        vm.prank(jurorB);
        mgr.vote(ASSERTION, true);
        assertFalse(mgr.isResolved(ASSERTION)); // not yet at threshold

        vm.prank(jurorC);
        mgr.vote(ASSERTION, false); // 2 yes, 1 no

        assertTrue(mgr.isResolved(ASSERTION));
        assertTrue(mgr.juryOutcome(ASSERTION)); // majority truthful
    }

    function test_juryOutcome_majorityFalse() public {
        vm.prank(oov3);
        mgr.assertionDisputedCallback(ASSERTION);

        vm.prank(jurorA);
        mgr.vote(ASSERTION, false);
        vm.prank(jurorB);
        mgr.vote(ASSERTION, false);
        vm.prank(jurorC);
        mgr.vote(ASSERTION, true); // 2 no, 1 yes

        assertFalse(mgr.juryOutcome(ASSERTION));
    }

    function test_vote_afterResolved_reverts() public {
        vm.prank(oov3);
        mgr.assertionDisputedCallback(ASSERTION);

        vm.prank(jurorA);
        mgr.vote(ASSERTION, true);
        vm.prank(jurorB);
        mgr.vote(ASSERTION, true);
        vm.prank(jurorC);
        mgr.vote(ASSERTION, true); // resolves

        vm.expectRevert(JurisdictionEscalationManager.BadState.selector);
        vm.prank(jurorA);
        mgr.vote(ASSERTION, true);
    }

    function test_jurisdiction() public view {
        assertEq(mgr.jurisdiction(), bytes2("NG"));
    }
}
