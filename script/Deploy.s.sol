// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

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
import {OpenShopAccountFactory} from "../src/OpenShopAccountFactory.sol";
import {OpenShopPaymaster} from "../src/OpenShopPaymaster.sol";
import {ReputationStake} from "../src/ReputationStake.sol";
import {StakeMarketFactory} from "../src/StakeMarketFactory.sol";
import {StakeAMM} from "../src/StakeAMM.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {IKYCRegistry} from "../src/interfaces/IKYCRegistry.sol";
import {IConditionalTokens} from "../src/interfaces/IConditionalTokens.sol";

/// @notice Deploys the full v1 Shop on-chain core and wires the roles.
/// Run: `PRIVATE_KEY=0x... forge script script/Deploy.s.sol:Deploy --rpc-url base --broadcast`
contract Deploy is Script {
    function run() external returns (address vault, address mirror) {
        uint256 deployerPk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPk);

        // L0 EntryPoint v0.8 (never redeployed — build plan §3). Deterministic CREATE2
        // address, same on every chain. Bytecode-verify before mainnet (docs/DEPENDENCIES.md).
        address entryPoint = vm.envOr("ENTRY_POINT", address(0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108));
        uint256 recoveryTimelock = 24 hours; // §4.1 (24–48h window)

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
        address accountFactory = address(new OpenShopAccountFactory(IEntryPoint(entryPoint), recoveryTimelock));
        address paymaster = address(new OpenShopPaymaster(IEntryPoint(entryPoint))); // gas sponsorship (§4.4)

        // Reputation vouch pools (§4.6). Stake token = USDC (Base Sepolia default).
        // The vault is the sole slasher (lost disputes) + FEE_ROLE accrual is driven by
        // the treasury/settlement layer off-chain (kobo↔USDC conversion is not on-chain).
        address stakeToken = vm.envOr("STAKE_TOKEN", address(0x036CbD53842c5426634e7929541eC2318f3dCF7e));
        address reputation = address(new ReputationStake(IERC20(stakeToken), IKYCRegistry(kyc)));
        ReputationStake(reputation).grantRole(ReputationStake(reputation).FEE_ROLE(), deployer);
        ReputationStake(reputation).grantRole(ReputationStake(reputation).SLASH_ROLE(), vault);
        EscrowVault(vault).setReputation(reputation);

        // Stake markets (§4.7, Phase 3 reference). CTF is an L0 dependency: use a
        // conditional-token contract ALREADY LIVE on the target chain (no CTF on Sepolia —
        // deploy a test CTF or target Base mainnet). Default = the 0.8.24 CTF port on Base.
        address ctf = vm.envOr("CTF", address(0x9003C82aCD2323366051f3a6fcd3272F0c04b554));
        address stakeMarket = address(new StakeMarketFactory(IConditionalTokens(ctf), IERC20(stakeToken), IKYCRegistry(kyc)));
        StakeMarketFactory(stakeMarket).grantRole(StakeMarketFactory(stakeMarket).RESOLVER_ROLE(), deployer);
        address stakeAmm = address(new StakeAMM(IERC20(stakeToken), 200)); // 2% taker fee (§4.7)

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
        console.log("OpenShopAccountFactory:", accountFactory);
        console.log("OpenShopPaymaster:", paymaster);
        console.log("ReputationStake:", reputation);
        console.log("StakeMarketFactory:", stakeMarket);
        console.log("StakeAMM:", stakeAmm);
    }
}
