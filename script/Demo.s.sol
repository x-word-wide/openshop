// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {EscrowVault, IEscrowVault} from "../src/EscrowVault.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {Resolver} from "../src/Resolver.sol";
import {ProtocolConfig} from "../src/ProtocolConfig.sol";
import {ReceiptMirrorAdapter} from "../src/ReceiptMirrorAdapter.sol";
import {PolicyAdapter} from "../src/PolicyAdapter.sol";
import {FoodBarnVault} from "../src/FoodBarnVault.sol";

/// @notice End-to-end demo: deploy the full v1 stack and run the complete Shop + FoodBarn
/// lifecycle. Run: `PRIVATE_KEY=0x... forge script script/Demo.s.sol:Demo --rpc-url <chain> --broadcast`
contract Demo is Script {
    uint256 internal constant PK1 = 0xA11CE; // attestor 1 (Anchor)
    uint256 internal constant PK2 = 0xB0B; // attestor 2 (OpenShop oracle)
    address internal constant SELLER = address(0x51A11E);

    function run() external {
        uint256 deployerPk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPk); // also the buyer in this demo

        vm.startBroadcast(deployerPk);

        // ---- deploy ----
        EscrowVault vault = new EscrowVault(deployer);
        KYCRegistry kyc = new KYCRegistry(deployer);
        Resolver resolver = new Resolver();
        ProtocolConfig cfg = new ProtocolConfig(deployer);
        PolicyAdapter policy = new PolicyAdapter(deployer);
        FoodBarnVault foodbarn = new FoodBarnVault(deployer);

        address[] memory att = new address[](2);
        att[0] = vm.addr(PK1);
        att[1] = vm.addr(PK2);
        ReceiptMirrorAdapter mirror = new ReceiptMirrorAdapter(address(vault), att);

        vault.grantRole(vault.RECEIPT_MIRROR_ROLE(), address(mirror));
        vault.revokeRole(vault.RECEIPT_MIRROR_ROLE(), deployer);
        vault.setPolicyAdapter(address(policy));
        vault.setKycRegistry(address(kyc));
        vault.setUmaOracle(deployer); // demo only — the deployer is the temporary oracle

        // ---- identity ----
        bytes32 buyerNull = keccak256("buyer-nullifier");
        bytes32 sellerNull = keccak256("seller-nullifier");
        kyc.setKyc(buyerNull, 2, bytes2("NG"));
        kyc.setKyc(sellerNull, 2, bytes2("NG"));
        kyc.linkAccount(deployer, buyerNull);
        kyc.linkAccount(SELLER, sellerNull);
        resolver.mint("demian", deployer, buyerNull);
        resolver.mint("lagos", SELLER, sellerNull);

        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = IEscrowVault.Milestone({amount: 9900, dueDateHash: bytes32(0), proofHash: bytes32(0), released: false});

        // ---- Shop: create -> fund -> approve -> settled ----
        bytes32 id = vault.createAgreement(deployer, SELLER, ms, 100, 7 days, bytes32(0));
        console.log("create: status =", uint256(vault.statusOf(id)));

        bytes32 nonce = keccak256("demo-receipt-1");
        uint256 expiry = block.timestamp + 1 hours;
        bytes32 digest = mirror.fundsHeldDigest(id, 10000, nonce, expiry);
        bytes[] memory sigs = new bytes[](2);
        sigs[0] = _sign(PK1, digest);
        sigs[1] = _sign(PK2, digest);
        mirror.attestAndCredit(id, 10000, nonce, expiry, sigs);
        console.log("credit: status =", uint256(vault.statusOf(id)));

        vault.approveMilestone(id, 0, "");
        console.log("approve: status =", uint256(vault.statusOf(id)), "released =", vault.releasedAmountOf(id));

        // ---- Shop: dispute -> resolve ----
        bytes32 id2 = vault.createAgreement(deployer, SELLER, ms, 100, 7 days, bytes32(0));
        bytes32 nonce2 = keccak256("demo-receipt-2");
        bytes32 digest2 = mirror.fundsHeldDigest(id2, 10000, nonce2, expiry);
        bytes[] memory sigs2 = new bytes[](2);
        sigs2[0] = _sign(PK1, digest2);
        sigs2[1] = _sign(PK2, digest2);
        mirror.attestAndCredit(id2, 10000, nonce2, expiry, sigs2);
        vault.raiseDispute(id2);
        console.log("dispute: status =", uint256(vault.statusOf(id2)));
        vault.resolveDispute(id2, true); // deployer is the temporary oracle
        console.log("resolve: status =", uint256(vault.statusOf(id2)));

        // ---- FoodBarn: fund -> mark -> dispatch ----
        foodbarn.fundWallet(deployer, 10000, keccak256("fb-receipt-1"));
        foodbarn.markBoxes(10000);
        (, uint256 foodPool, , uint256 pendingFee) = foodbarn.balanceOf(deployer);
        console.log("foodbarn foodPool =", foodPool, "pendingFee =", pendingFee);
        foodbarn.dispatch(deployer, foodPool);
        console.log("foodbarn treasury =", foodbarn.totalTreasury(), "paidOut =", foodbarn.totalPaidOut());

        vm.stopBroadcast();
        console.log("Demo complete.");
        console.log("Shop funded:", vault.fundedAmountOf(id));
        console.log("Shop milestone:", vault.totalMilestoneOf(id));
        console.log("Shop fee:", vault.feeOf(id));
        console.log("FoodBarn conservation:", foodbarn.conserved());
    }

    function _sign(uint256 pk, bytes32 digest) internal returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }
}
