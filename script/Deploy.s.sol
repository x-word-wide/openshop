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
    struct Deployed {
        address vault;
        address kyc;
        address resolver;
        address cfg;
        address policy;
        address foodbarn;
        address slotTrade;
        address hubRedemption;
        address circle;
        address accountFactory;
        address paymaster;
        address reputation;
        address stakeMarket;
        address stakeAmm;
        address mirror;
    }

    function run() external returns (address vault, address mirror) {
        uint256 deployerPk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(deployerPk);

        // L0 EntryPoint v0.8 (never redeployed — build plan §3). Deterministic CREATE2
        // address, same on every chain. Bytecode-verify before mainnet (docs/DEPENDENCIES.md).
        address entryPoint = vm.envOr("ENTRY_POINT", address(0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108));

        vm.startBroadcast(deployerPk);
        Deployed memory d = _deploy(deployer, entryPoint);
        _wireRoles(deployer, d);
        vm.stopBroadcast();

        _log(d);
        return (d.vault, d.mirror);
    }

    function _deploy(address deployer, address entryPoint) internal returns (Deployed memory d) {
        uint256 recoveryTimelock = 24 hours; // §4.1 (24–48h window)

        d.vault = address(new EscrowVault(deployer));
        d.kyc = address(new KYCRegistry(deployer));
        d.resolver = address(new Resolver());
        d.cfg = address(new ProtocolConfig(deployer));
        d.policy = address(new PolicyAdapter(deployer));
        d.foodbarn = address(new FoodBarnVault(deployer));
        d.slotTrade = address(new SlotTrade(deployer));
        d.hubRedemption = address(new HubRedemption(deployer));
        d.circle = address(new Circle(30, 100, deployer)); // 30 seats, ₦1.00/cycle (demo)
        d.accountFactory = address(new OpenShopAccountFactory(IEntryPoint(entryPoint), recoveryTimelock));
        d.paymaster = address(new OpenShopPaymaster(IEntryPoint(entryPoint))); // gas sponsorship (§4.4)

        // Reputation vouch pools (§4.6). Stake token = USDC (Base Sepolia default).
        address stakeToken = vm.envOr("STAKE_TOKEN", address(0x036CbD53842c5426634e7929541eC2318f3dCF7e));
        d.reputation = address(new ReputationStake(IERC20(stakeToken), IKYCRegistry(d.kyc)));

        // Stake markets (§4.7, Phase 3 reference). CTF is an L0 dependency: use a
        // conditional-token contract ALREADY LIVE on the target chain. Default = the
        // 0.8.24 CTF port on Base.
        address ctf = vm.envOr("CTF", address(0x9003C82aCD2323366051f3a6fcd3272F0c04b554));
        d.stakeMarket = address(new StakeMarketFactory(IConditionalTokens(ctf), IERC20(stakeToken), IKYCRegistry(d.kyc)));
        d.stakeAmm = address(new StakeAMM(IERC20(stakeToken), 200)); // 2% taker fee (§4.7)

        // v1 attestors: Anchor + OpenShop oracle (2-of-3 structure, 2 required).
        address[] memory att = new address[](2);
        att[0] = deployer;
        att[1] = vm.addr(uint256(keccak256("open-shop-oracle")));
        d.mirror = address(new ReceiptMirrorAdapter(d.vault, att));
    }

    function _wireRoles(address deployer, Deployed memory d) internal {
        ReputationStake(d.reputation).grantRole(ReputationStake(d.reputation).FEE_ROLE(), deployer);
        ReputationStake(d.reputation).grantRole(ReputationStake(d.reputation).SLASH_ROLE(), d.vault);
        EscrowVault(d.vault).setReputation(d.reputation);

        StakeMarketFactory(d.stakeMarket).grantRole(StakeMarketFactory(d.stakeMarket).RESOLVER_ROLE(), deployer);

        // The ReceiptMirrorAdapter is the sole credit authority; admin no longer credits.
        EscrowVault(d.vault).grantRole(EscrowVault(d.vault).RECEIPT_MIRROR_ROLE(), d.mirror);
        EscrowVault(d.vault).revokeRole(EscrowVault(d.vault).RECEIPT_MIRROR_ROLE(), deployer);
        EscrowVault(d.vault).setPolicyAdapter(d.policy);
        EscrowVault(d.vault).setKycRegistry(d.kyc);
    }

    function _log(Deployed memory d) internal view {
        console.log("EscrowVault:", d.vault);
        console.log("KYCRegistry:", d.kyc);
        console.log("Resolver:", d.resolver);
        console.log("ProtocolConfig:", d.cfg);
        console.log("PolicyAdapter:", d.policy);
        console.log("ReceiptMirrorAdapter:", d.mirror);
        console.log("FoodBarnVault:", d.foodbarn);
        console.log("SlotTrade:", d.slotTrade);
        console.log("HubRedemption:", d.hubRedemption);
        console.log("Circle:", d.circle);
        console.log("OpenShopAccountFactory:", d.accountFactory);
        console.log("OpenShopPaymaster:", d.paymaster);
        console.log("ReputationStake:", d.reputation);
        console.log("StakeMarketFactory:", d.stakeMarket);
        console.log("StakeAMM:", d.stakeAmm);
    }
}
