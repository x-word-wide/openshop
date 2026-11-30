// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {EscrowVault} from "../src/EscrowVault.sol";
import {KYCRegistry} from "../src/KYCRegistry.sol";
import {Resolver} from "../src/Resolver.sol";
import {ProtocolConfig} from "../src/ProtocolConfig.sol";
import {ReceiptMirrorAdapter} from "../src/ReceiptMirrorAdapter.sol";
import {PolicyAdapter} from "../src/PolicyAdapter.sol";
import {FoodBarnVault} from "../src/FoodBarnVault.sol";
import {SlotTrade} from "../src/SlotTrade.sol";
import {HubRedemption} from "../src/HubRedemption.sol";
import {Circle} from "../src/Circle.sol";

/// @notice Deploys the full v1 Shop on-chain core and wires the roles.
/// Run: `PRIVATE_KEY=0x... forge script script/Deploy.s.sol:Deploy --rpc-url base --broadcast`
contract Deploy is Script {
    function run() external returns (address vault, address mirror) {
        uint256 deployerPk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPk);

        vm.startBroadcast(deployerPk);

        vault = address(new EscrowVault(deployer));
        address kyc = address(new KYCRegistry(deployer));
        address resolver = address(new Resolver());
        address cfg = address(new ProtocolConfig(deployer));
        address policy = address(new PolicyAdapter(deployer));
        address foodbarn = address(new FoodBarnVault(deployer));
        address slotTrade = address(new SlotTrade(deployer));
        address hubRedemption = address(new HubRedemption(deployer));
        address circle = address(new Circle(30, 100, deployer)); // 30 seats, ₦1.00/cycle (demo)

        // v1 attestors: Anchor + OpenShop oracle (2-of-3 structure, 2 required).
        // Replace att[1] with the real oracle signer at deploy time.
        address[] memory att = new address[](2);
        att[0] = deployer;
        att[1] = vm.addr(uint256(keccak256("open-shop-oracle")));
        mirror = address(new ReceiptMirrorAdapter(vault, att));

        // The ReceiptMirrorAdapter is the sole credit authority; admin no longer credits.
        EscrowVault(vault).grantRole(EscrowVault(vault).RECEIPT_MIRROR_ROLE(), mirror);
        EscrowVault(vault).revokeRole(EscrowVault(vault).RECEIPT_MIRROR_ROLE(), deployer);
        EscrowVault(vault).setPolicyAdapter(policy);
        EscrowVault(vault).setKycRegistry(kyc);

        vm.stopBroadcast();

        // Emit the deployed addresses for the record.
        console.log("EscrowVault:", vault);
        console.log("KYCRegistry:", kyc);
        console.log("Resolver:", resolver);
        console.log("ProtocolConfig:", cfg);
        console.log("PolicyAdapter:", policy);
        console.log("ReceiptMirrorAdapter:", mirror);
        console.log("FoodBarnVault:", foodbarn);
        console.log("SlotTrade:", slotTrade);
        console.log("HubRedemption:", hubRedemption);
        console.log("Circle:", circle);
    }
}
