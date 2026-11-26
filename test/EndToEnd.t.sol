// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EscrowVault, IEscrowVault} from "../src/EscrowVault.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {Resolver} from "../src/Resolver.sol";
import {ProtocolConfig} from "../src/ProtocolConfig.sol";
import {ReceiptMirrorAdapter} from "../src/ReceiptMirrorAdapter.sol";
import {PolicyAdapter} from "../src/PolicyAdapter.sol";

/// @notice End-to-end smoke test: deploys the full v1 Shop stack and runs the happy
/// path (KYC → handle → deal → attest+credit → agent approves milestone → settled),
/// plus agent-policy negative cases.
contract EndToEndTest is Test {
    address internal constant BUYER = address(0xA11CE);
    address internal constant SELLER = address(0xB0B);
    address internal constant AGENT = address(0x5E5510);
    bytes32 internal constant BUYER_NULL = keccak256("buyer-nullifier");
    bytes32 internal constant SELLER_NULL = keccak256("seller-nullifier");

    EscrowVault internal vault;
    KYCRegistry internal kyc;
    Resolver internal resolver;
    ProtocolConfig internal cfg;
    PolicyAdapter internal policy;
    ReceiptMirrorAdapter internal mirror;

    uint256 internal constant PK1 = 0xA11CE;
    uint256 internal constant PK2 = 0xB0B;

    function setUp() public {
        kyc = new KYCRegistry(address(this));
        resolver = new Resolver();
        cfg = new ProtocolConfig(address(this));
        vault = new EscrowVault(address(this));
        policy = new PolicyAdapter(address(this));
        vault.setPolicyAdapter(address(policy));

        address[] memory att = new address[](2);
        att[0] = vm.addr(PK1);
        att[1] = vm.addr(PK2);
        mirror = new ReceiptMirrorAdapter(address(vault), att);
        vault.grantRole(vault.RECEIPT_MIRROR_ROLE(), address(mirror));
        vault.revokeRole(vault.RECEIPT_MIRROR_ROLE(), address(this));
    }

    function _sig(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _createAndFund() internal returns (bytes32 id) {
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = IEscrowVault.Milestone({amount: 9900, dueDateHash: bytes32(0), proofHash: bytes32(0), released: false});
        vm.prank(BUYER);
        id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0)); // funded = 10000

        bytes32 nonce = keccak256(abi.encodePacked("receipt", id));
        uint256 expiry = block.timestamp + 1 hours;
        bytes32 digest = mirror.fundsHeldDigest(id, 10000, nonce, expiry);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sig(PK1, digest);
        sigs[1] = _sig(PK2, digest);
        mirror.attestAndCredit(id, 10000, nonce, expiry, sigs);
    }

    // ---------------------------------------------------------------- full happy path

    function test_fullHappyPath() public {
        kyc.setKyc(BUYER_NULL, 2, bytes2("NG"));
        kyc.setKyc(SELLER_NULL, 2, bytes2("NG"));
        resolver.mint("kemi", BUYER, BUYER_NULL);
        resolver.mint("lagos", SELLER, SELLER_NULL);

        bytes32 id = _createAndFund();
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.FUNDED));

        // Agent (session key) approves the milestone within policy.
        policy.grant(AGENT, BUYER, 10000, 10000, block.timestamp + 30 days);
        vm.prank(AGENT);
        vault.approveMilestone(id, 0, "");
        assertEq(vault.releasedAmountOf(id), 9900);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
    }

    // ---------------------------------------------------------------- agent policy

    function test_agentOverCapDenied() public {
        bytes32 id = _createAndFund();
        policy.grant(AGENT, BUYER, 5000, 5000, block.timestamp + 30 days); // capPerTx < 9900
        vm.prank(AGENT);
        vm.expectRevert("policy denied");
        vault.approveMilestone(id, 0, "");
    }

    function test_agentRevokedDenied() public {
        bytes32 id = _createAndFund();
        policy.grant(AGENT, BUYER, 10000, 10000, block.timestamp + 30 days);
        policy.revoke(AGENT);
        vm.prank(AGENT);
        vm.expectRevert("policy denied");
        vault.approveMilestone(id, 0, "");
    }

    function test_agentWrongPrincipalDenied() public {
        bytes32 id = _createAndFund();
        policy.grant(AGENT, SELLER, 10000, 10000, block.timestamp + 30 days); // bound to seller, not buyer
        vm.prank(AGENT);
        vm.expectRevert("not buyer");
        vault.approveMilestone(id, 0, "");
    }

    function test_buyerDirectApproveStillWorks() public {
        bytes32 id = _createAndFund();
        vm.prank(BUYER);
        vault.approveMilestone(id, 0, "");
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
    }

    // ---------------------------------------------------------------- PolicyAdapter daily cap

    function test_policyDailyCapResetsNextDay() public {
        policy.grant(AGENT, BUYER, 9900, 9900, block.timestamp + 30 days);
        assertTrue(policy.assertAllowed(AGENT, address(vault), 9900));
        policy.recordSpend(AGENT, 9900); // exhausts the daily cap
        assertFalse(policy.assertAllowed(AGENT, address(vault), 1));
        vm.warp(block.timestamp + 1 days);
        assertTrue(policy.assertAllowed(AGENT, address(vault), 9900)); // new day resets
    }
}
