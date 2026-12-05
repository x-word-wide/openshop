// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {EscrowVault, IEscrowVault} from "../src/EscrowVault.sol";
import {ReceiptMirrorAdapter} from "../src/ReceiptMirrorAdapter.sol";

/// @notice Live UMA dispute demo on Base Sepolia using REAL testnet USDC (Circle faucet):
/// deploy a fresh EscrowVault, fund an agreement, then post a REAL UMA OOv3 assertion via
/// `raiseDispute` with a ₦-bond in USDC. The deployer must hold USDC first.
/// Run: PRIVATE_KEY=0x... forge script script/DisputeDemo.s.sol:DisputeDemo --rpc-url https://sepolia.base.org --broadcast
contract DisputeDemo is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);

        // Real UMA OOv3 on Base Sepolia (pinned in docs/DEPENDENCIES.md).
        address umaOracle = 0x0F7fC5E6482f096380db6158f978167b57388deE;
        // Real USDC on Base Sepolia (the Circle faucet mints this).
        IERC20 usdc = IERC20(0x036CbD53842c5426634e7929541eC2318f3dCF7e);

        vm.startBroadcast(pk);

        // 1. fresh EscrowVault + ReceiptMirrorAdapter (2-of-2 attestors)
        EscrowVault vault = new EscrowVault(deployer);
        address[] memory att = new address[](2);
        att[0] = deployer;
        att[1] = vm.addr(uint256(keccak256("open-shop-oracle")));
        ReceiptMirrorAdapter mirror = new ReceiptMirrorAdapter(address(vault), att);
        vault.grantRole(vault.RECEIPT_MIRROR_ROLE(), address(mirror));

        // 2. create + fund an agreement (deployer is the buyer; credit directly for the demo)
        IEscrowVault.Milestone[] memory ms = new IEscrowVault.Milestone[](1);
        ms[0] = IEscrowVault.Milestone({amount: 9900, dueDateHash: bytes32(0), proofHash: bytes32(0), released: false});
        bytes32 agreementId = vault.createAgreement(deployer, address(0x000000000000000000000000000000000000dEaD), ms, 100, 7 days, bytes32(0));
        vault.credit(agreementId, keccak256("receipt-demo"));

        // 3. wire the UMA OOv3 + post a 1 USDC bond (demo amount)
        uint256 bond = 1_000_000; // 1 USDC (6 dp)
        vault.setUmaOracle(umaOracle);
        // Use the OOv3's default "ASSERT_TRUTH" identifier (custom identifiers need UMA
        // governance registration; the default is always supported).
        vault.setDisputeConfig(2 hours, bytes32("ASSERT_TRUTH"), bond, address(usdc));
        usdc.approve(address(vault), bond);
        vault.depositDisputeBond(bond);
        vault.approveDisputeBond(bond);

        // 4. raise the dispute → posts a REAL UMA OOv3 assertion (bond pulled from the vault)
        bytes32 assertionId = vault.raiseDispute(agreementId);

        vm.stopBroadcast();

        console.log("EscrowVault:", address(vault));
        console.log("ReceiptMirrorAdapter:", address(mirror));
        console.log("agreementId:", vm.toString(agreementId));
        console.log("assertionId:", vm.toString(assertionId));
        console.log("status:", uint256(vault.statusOf(agreementId)), "(2 = DISPUTED)");
    }
}
