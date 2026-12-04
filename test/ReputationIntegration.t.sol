// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {EscrowVault, IEscrowVault} from "../src/EscrowVault.sol";
import {ReputationStake} from "../src/ReputationStake.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {MockOptimisticOracleV3} from "./mocks/MockOptimisticOracleV3.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

/// @notice End-to-end wiring of EscrowVault → ReputationStake (§4.6): a lost dispute
/// slashes the seller's vouch pool to compensate the buyer.
contract ReputationIntegrationTest is Test {
    EscrowVault internal vault;
    ReputationStake internal reputation;
    KYCRegistry internal kyc;
    MockERC20 internal token;
    MockOptimisticOracleV3 internal oov3;

    address internal constant BUYER = address(0xA11CE);
    address internal constant SELLER = address(0xB0B);
    address internal constant ALICE = address(0xA1CE); // vouches for the seller
    bytes32 internal constant RECEIPT = keccak256("receipt-1");
    bytes32 internal constant SELLER_HANDLE = keccak256("seller_shop");

    function setUp() public {
        vault = new EscrowVault(address(this)); // admin
        kyc = new KYCRegistry(address(this)); // verifier
        token = new MockERC20();
        reputation = new ReputationStake(token, kyc);
        oov3 = new MockOptimisticOracleV3();

        vault.setUmaOracle(address(oov3));
        vault.setReputation(address(reputation));
        vault.setReputationSlashAmount(50 ether);
        // the vault is the sole slasher (lost disputes only)
        reputation.grantRole(reputation.SLASH_ROLE(), address(vault));

        // Alice is KYC-verified and vouches 100 into the seller's pool.
        _kyc(ALICE, keccak256("alice-nullifier"));
        token.mint(ALICE, 100 ether);
        vm.startPrank(ALICE);
        token.approve(address(reputation), 100 ether);
        reputation.stake(SELLER_HANDLE, 100 ether);
        vm.stopPrank();
    }

    function _kyc(address account, bytes32 nullifier) internal {
        kyc.setKyc(nullifier, 2, bytes2("NG"));
        kyc.linkAccount(account, nullifier);
    }

    function _createFunded() internal returns (bytes32 id) {
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = IEscrowVault.Milestone({amount: 9900, dueDateHash: bytes32(0), proofHash: bytes32(0), released: false});
        vm.prank(BUYER);
        id = vault.createAgreement(BUYER, SELLER, ms, 100, 7 days, bytes32(0));
        vm.prank(SELLER);
        vault.setSellerHandle(id, SELLER_HANDLE); // pre-funding
        vault.credit(id, RECEIPT);
    }

    function test_lostDispute_slashesSellerPool() public {
        bytes32 id = _createFunded();

        vm.prank(BUYER);
        vault.raiseDispute(id);

        // buyer wins → seller lost → slash the seller's vouch pool to the buyer
        vm.prank(address(oov3));
        vault.resolveDispute(id, true);

        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.REFUNDED));
        assertEq(reputation.assetsOf(SELLER_HANDLE, ALICE), 50 ether); // 100 - 50 slashed
        assertEq(token.balanceOf(BUYER), 50 ether); // buyer compensated
    }

    function test_sellerWins_noSlash() public {
        bytes32 id = _createFunded();

        vm.prank(BUYER);
        vault.raiseDispute(id);

        // seller wins → no slash
        vm.prank(address(oov3));
        vault.resolveDispute(id, false);

        assertEq(uint256(vault.statusOf(id)), uint256(IEscrowVault.Status.SETTLED));
        assertEq(reputation.assetsOf(SELLER_HANDLE, ALICE), 100 ether); // untouched
        assertEq(token.balanceOf(BUYER), 0);
    }

    function test_noReputation_noSlash() public {
        vault.setReputationSlashAmount(0); // disable
        bytes32 id = _createFunded();

        vm.prank(BUYER);
        vault.raiseDispute(id);
        vm.prank(address(oov3));
        vault.resolveDispute(id, true);

        assertEq(reputation.assetsOf(SELLER_HANDLE, ALICE), 100 ether); // no slash
    }

    function test_slashCapsAtPoolBalance() public {
        vault.setReputationSlashAmount(1000 ether); // more than the 100 in the pool
        bytes32 id = _createFunded();

        vm.prank(BUYER);
        vault.raiseDispute(id);
        vm.prank(address(oov3));
        vault.resolveDispute(id, true);

        assertEq(reputation.totalAssetsOf(SELLER_HANDLE), 0); // whole pool slashed
        assertEq(token.balanceOf(BUYER), 100 ether);
    }
}
