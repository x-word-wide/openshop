// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EscrowVault, IEscrowVault} from "../src/EscrowVault.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {Resolver} from "../src/Resolver.sol";
import {ProtocolConfig} from "../src/ProtocolConfig.sol";
import {ReceiptMirrorAdapter} from "../src/ReceiptMirrorAdapter.sol";

/// @notice Tests for the v1 Shop identity + config + fiat-bridge contracts.
contract CoreContractsTest is Test {
    KYCRegistry internal kyc;
    Resolver internal resolver;
    ProtocolConfig internal cfg;
    EscrowVault internal vault;
    ReceiptMirrorAdapter internal mirror;

    address internal constant BUYER = address(0xA11CE);
    address internal constant SELLER = address(0xB0B);
    bytes32 internal constant NULLIFIER = keccak256("buyer-nullifier");

    function setUp() public {
        kyc = new KYCRegistry(address(this));
        resolver = new Resolver();
        cfg = new ProtocolConfig(address(this));
        vault = new EscrowVault(address(this));
    }

    // ---------------------------------------------------------------- KYCRegistry

    function test_kycSetAndRead() public {
        kyc.setKyc(NULLIFIER, 2, bytes2("NG"));
        assertTrue(kyc.isVerified(NULLIFIER));
        assertEq(kyc.tierOf(NULLIFIER), 2);
        assertEq(kyc.countryOf(NULLIFIER), bytes2("NG"));
    }

    function test_kycOnlyVerifier() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        kyc.setKyc(NULLIFIER, 2, bytes2("NG"));
    }

    function test_linkAccountAndVerifiedAccount() public {
        kyc.setKyc(NULLIFIER, 2, bytes2("NG"));
        assertFalse(kyc.isVerifiedAccount(BUYER));
        kyc.linkAccount(BUYER, NULLIFIER);
        assertTrue(kyc.isVerifiedAccount(BUYER));
    }

    function test_kycGate() public {
        vault.setKycRegistry(address(kyc));
        kyc.setKyc(NULLIFIER, 2, bytes2("NG"));
        kyc.linkAccount(BUYER, NULLIFIER);

        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = IEscrowVault.Milestone({amount: 9900, dueDateHash: bytes32(0), proofHash: bytes32(0), released: false});

        // seller not verified -> deal cannot be created
        vm.prank(BUYER);
        vm.expectRevert("seller not KYC");
        vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));

        // link seller -> deal creates
        bytes32 sellerNull = keccak256("seller-nullifier");
        kyc.setKyc(sellerNull, 2, bytes2("NG"));
        kyc.linkAccount(SELLER, sellerNull);
        vm.prank(BUYER);
        vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));
    }

    // ---------------------------------------------------------------- Resolver

    function test_handleMintAndResolve() public {
        resolver.mint("kemi", BUYER, NULLIFIER);
        (address account, bytes32 n) = resolver.resolve("kemi");
        assertEq(account, BUYER);
        assertEq(n, NULLIFIER);
        assertEq(resolver.accountOf("kemi"), BUYER);
    }

    function test_handleOnePerNullifier() public {
        resolver.mint("kemi", BUYER, NULLIFIER);
        vm.expectRevert("already has handle");
        resolver.mint("other", BUYER, NULLIFIER);
    }

    function test_handleNameTaken() public {
        resolver.mint("kemi", BUYER, NULLIFIER);
        vm.expectRevert("name taken");
        resolver.mint("kemi", SELLER, keccak256("other-nullifier"));
    }

    function test_handleInvalidChars() public {
        vm.expectRevert("invalid chars");
        resolver.mint("Kemi", BUYER, NULLIFIER); // uppercase not allowed (must be pre-normalized)
    }

    function test_handleReserved() public {
        resolver.reserveName("admin");
        vm.expectRevert("reserved");
        resolver.mint("admin", BUYER, NULLIFIER);
    }

    function test_setContentHash() public {
        resolver.mint("kemi", BUYER, NULLIFIER);
        bytes memory ch = hex"e30101701220abcdefabcdefabcdefabcdefabcdefabcdefabcdef";
        vm.prank(BUYER);
        resolver.setContentHash("kemi", ch);
        assertEq(resolver.contenthashOf("kemi"), ch);
    }

    function test_setContentHash_onlyOwner() public {
        resolver.mint("kemi", BUYER, NULLIFIER);
        vm.prank(address(0xDEAD));
        vm.expectRevert("not owner");
        resolver.setContentHash("kemi", hex"abcdef");
    }

    // ---------------------------------------------------------------- ProtocolConfig

    function test_configSet() public {
        cfg.setProtocolFeeBps(150);
        assertEq(cfg.protocolFeeBps(), 150);
    }

    function test_configFeeCap() public {
        vm.expectRevert("fee >= 100%");
        cfg.setProtocolFeeBps(10_000);
    }

    function test_configOnlyOperator() public {
        vm.prank(address(0xDEAD));
        vm.expectRevert();
        cfg.setProtocolFeeBps(150);
    }

    // ---------------------------------------------------------------- ReceiptMirrorAdapter

    uint256 internal constant PK1 = 0xA11CE;
    uint256 internal constant PK2 = 0xB0B;
    uint256 internal constant PK_BAD = 0xC0FFEE;

    function _deployMirror() internal returns (ReceiptMirrorAdapter m) {
        address[] memory att = new address[](2);
        att[0] = vm.addr(PK1);
        att[1] = vm.addr(PK2);
        m = new ReceiptMirrorAdapter(address(vault), att);
        vault.grantRole(vault.RECEIPT_MIRROR_ROLE(), address(m));
        vault.revokeRole(vault.RECEIPT_MIRROR_ROLE(), address(this)); // admin no longer credits
    }

    function _newAgreement() internal returns (bytes32 id) {
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = IEscrowVault.Milestone({amount: 9900, dueDateHash: bytes32(0), proofHash: bytes32(0), released: false});
        vm.prank(BUYER);
        id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0)); // fundedAmount = 10000
    }

    function _sig(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_attestAndCredit() public {
        ReceiptMirrorAdapter m = _deployMirror();
        bytes32 id = _newAgreement();
        bytes32 nonce = keccak256("receipt-1");
        uint256 expiry = block.timestamp + 1 hours;

        bytes32 digest = m.fundsHeldDigest(id, 10000, nonce, expiry);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sig(PK1, digest);
        sigs[1] = _sig(PK2, digest);

        m.attestAndCredit(id, 10000, nonce, expiry, sigs);
        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.FUNDED));
    }

    function test_attestAmountMismatch() public {
        ReceiptMirrorAdapter m = _deployMirror();
        bytes32 id = _newAgreement();
        bytes32 nonce = keccak256("receipt-1");
        uint256 expiry = block.timestamp + 1 hours;
        bytes32 digest = m.fundsHeldDigest(id, 9999, nonce, expiry);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sig(PK1, digest);
        sigs[1] = _sig(PK2, digest);
        vm.expectRevert("amount mismatch");
        m.attestAndCredit(id, 9999, nonce, expiry, sigs);
    }

    function test_attestNotAttestor() public {
        ReceiptMirrorAdapter m = _deployMirror();
        bytes32 id = _newAgreement();
        bytes32 nonce = keccak256("receipt-1");
        uint256 expiry = block.timestamp + 1 hours;
        bytes32 digest = m.fundsHeldDigest(id, 10000, nonce, expiry);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sig(PK1, digest);
        sigs[1] = _sig(PK_BAD, digest); // not an attestor
        vm.expectRevert("not attestor");
        m.attestAndCredit(id, 10000, nonce, expiry, sigs);
    }

    function test_attestInsufficientSignatures() public {
        ReceiptMirrorAdapter m = _deployMirror();
        bytes32 id = _newAgreement();
        bytes32 nonce = keccak256("receipt-1");
        uint256 expiry = block.timestamp + 1 hours;
        bytes32 digest = m.fundsHeldDigest(id, 10000, nonce, expiry);
        bytes[] memory sigs = new bytes[](1);
        sigs[0] = _sig(PK1, digest);
        vm.expectRevert("wrong sig count");
        m.attestAndCredit(id, 10000, nonce, expiry, sigs);
    }

    function test_attestExpired() public {
        ReceiptMirrorAdapter m = _deployMirror();
        bytes32 id = _newAgreement();
        bytes32 nonce = keccak256("receipt-1");
        uint256 expiry = block.timestamp - 1; // already expired
        bytes32 digest = m.fundsHeldDigest(id, 10000, nonce, expiry);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sig(PK1, digest);
        sigs[1] = _sig(PK2, digest);
        vm.expectRevert("expired");
        m.attestAndCredit(id, 10000, nonce, expiry, sigs);
    }
}
