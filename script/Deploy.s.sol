// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Script} from "forge-std/Script.sol";
import {console} from "forge-std/console.sol";
import {AdminRegistry} from "../src/AdminRegistry.sol";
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
import {RentalVault} from "../src/RentalVault.sol";
import {SwapVault} from "../src/SwapVault.sol";
import {TaskVault} from "../src/TaskVault.sol";
import {SubscriptionVault} from "../src/SubscriptionVault.sol";
import {BidCircle} from "../src/BidCircle.sol";
import {DealTemplateRegistry} from "../src/DealTemplateRegistry.sol";
import {CountryBadge} from "../src/CountryBadge.sol";
import {JurisdictionEscalationManager} from "../src/JurisdictionEscalationManager.sol";
import {StakeTradePolicy} from "../src/StakeTradePolicy.sol";
import {StakeSecondaryZone} from "../src/StakeSecondaryZone.sol";
import {IEntryPoint} from "account-abstraction/interfaces/IEntryPoint.sol";
import {IERC20} from "openzeppelin-contracts/contracts/token/ERC20/IERC20.sol";
import {IKYCRegistry} from "../src/interfaces/IKYCRegistry.sol";
import {IConditionalTokens} from "../src/interfaces/IConditionalTokens.sol";
import {IEAS} from "../src/interfaces/IEAS.sol";

interface IAccessControlLike {
    function DEFAULT_ADMIN_ROLE() external view returns (bytes32);
    function grantRole(bytes32 role, address account) external;
    function revokeRole(bytes32 role, address account) external;
}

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
        address rental;
        address swap;
        address task;
        address subscription;
        address bidCircle;
        address dealTemplate;
        address stakePolicy;
        address stakeZone;
        address countryBadge;
        address jurisdiction;
        address adminRegistry;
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

        // Deal-kind vaults (§4.23 rentals, §4.24 swaps, §4.25 tasks, §4.11 subscriptions).
        d.rental = address(new RentalVault(deployer));
        d.swap = address(new SwapVault(deployer));
        d.task = address(new TaskVault(deployer));
        d.subscription = address(new SubscriptionVault(deployer));
        d.bidCircle = address(new BidCircle(30, 100, deployer)); // 30 seats, ₦1.00/cycle (demo)

        // Deal engine template registry (§4.27) + Stake secondary-trading policy (§4.7).
        d.dealTemplate = address(new DealTemplateRegistry(deployer));
        d.stakePolicy = address(new StakeTradePolicy());

        // Stake secondary-trading Seaport Zone (§4.7). L0: the canonical Seaport 1.6.
        address seaport = vm.envOr("SEAPORT", address(0x0000000000000068F116a894984e2DB1123eB395));
        d.stakeZone = address(new StakeSecondaryZone(StakeTradePolicy(d.stakePolicy), seaport));

        // CountryBadge (EAS, §4.8) — needs a live EAS + a schema UID (created off-chain via
        // the EAS SDK). Skipped until COUNTRY_BADGE_SCHEMA_UID is set.
        address eas = vm.envOr("EAS", address(0x4200000000000000000000000000000000000021));
        bytes32 countrySchema = vm.envOr("COUNTRY_BADGE_SCHEMA_UID", bytes32(0));
        if (countrySchema != bytes32(0)) {
            d.countryBadge = address(new CountryBadge(IEAS(eas), countrySchema));
        }

        // JurisdictionEscalationManager (§4.8) — one instance per jurisdiction. Deploy the
        // NG instance by default; add GH/KE instances as their licensed rails land.
        bytes2 jurisdiction = "NG";
        uint256 jurorThreshold = vm.envOr("JUROR_THRESHOLD", uint256(3));
        d.jurisdiction = address(new JurisdictionEscalationManager(jurisdiction, jurorThreshold));

        // Central admin registry (docs/GAPS.md §4). The deployer is the initial SUPER_ADMIN;
        // ADMIN_ROLE holders are appointed later via the registry itself.
        d.adminRegistry = address(new AdminRegistry(deployer));
    }

    function _wireRoles(address deployer, Deployed memory d) internal {
        ReputationStake(d.reputation).grantRole(ReputationStake(d.reputation).FEE_ROLE(), deployer);
        ReputationStake(d.reputation).grantRole(ReputationStake(d.reputation).SLASH_ROLE(), d.vault);
        EscrowVault(d.vault).setReputation(d.reputation);

        StakeMarketFactory(d.stakeMarket).grantRole(StakeMarketFactory(d.stakeMarket).RESOLVER_ROLE(), deployer);

        // The Seaport Zone commits positions in the trade policy (§4.7).
        StakeTradePolicy(d.stakePolicy).grantRole(StakeTradePolicy(d.stakePolicy).RECORDER_ROLE(), d.stakeZone);

        // The ReceiptMirrorAdapter is the sole credit authority; admin no longer credits.
        EscrowVault(d.vault).grantRole(EscrowVault(d.vault).RECEIPT_MIRROR_ROLE(), d.mirror);
        EscrowVault(d.vault).revokeRole(EscrowVault(d.vault).RECEIPT_MIRROR_ROLE(), deployer);
        EscrowVault(d.vault).setPolicyAdapter(d.policy);
        EscrowVault(d.vault).setKycRegistry(d.kyc);

        _wireAdminRegistry(deployer, d);
    }

    /// @notice Hand DEFAULT_ADMIN_ROLE on the admin-manageable contracts to the
    /// AdminRegistry and whitelist the roles admins may move through it (docs/GAPS.md §4).
    /// The deployer keeps direct control (it remains DEFAULT_ADMIN_ROLE holder on every
    /// contract) and can renounce later; the registry is the management layer on top.
    function _wireAdminRegistry(address deployer, Deployed memory d) internal {
        AdminRegistry reg = AdminRegistry(d.adminRegistry);

        // (contract, role) pairs admins may grant/revoke. Deliberately narrow: only
        // operational roles, never DEFAULT_ADMIN_ROLE or system-owned roles
        // (RECEIPT_MIRROR_ROLE, SLASH_ROLE, ...).
        _manage(reg, d.kyc, true, KYCRegistry(d.kyc).VERIFIER_ROLE());
        _manage(reg, d.cfg, true, ProtocolConfig(d.cfg).OPERATOR_ROLE());
        _manage(reg, d.resolver, true, Resolver(d.resolver).MINTER_ROLE());
        _manage(reg, d.foodbarn, true, FoodBarnVault(d.foodbarn).DISPATCHER_ROLE());
        _manage(reg, d.hubRedemption, true, HubRedemption(d.hubRedemption).HUB_ROLE());
        _manage(reg, d.dealTemplate, true, DealTemplateRegistry(d.dealTemplate).GUARDIAN_ROLE());
        _manage(reg, d.policy, true, PolicyAdapter(d.policy).GRANTER_ROLE());
        _manage(reg, d.rental, true, RentalVault(d.rental).CREDITOR_ROLE());
        _manage(reg, d.swap, true, SwapVault(d.swap).RESOLVER_ROLE());
        _manage(reg, d.task, true, TaskVault(d.task).CREDITOR_ROLE());
        _manage(reg, d.subscription, true, SubscriptionVault(d.subscription).CREDITOR_ROLE());
        _manage(reg, d.stakeMarket, true, StakeMarketFactory(d.stakeMarket).RESOLVER_ROLE());

        // Registered but NOT role-whitelisted: super-admin-only management (e.g. handover
        // of DEFAULT_ADMIN_ROLE via grantRoleOnAsSuper).
        reg.register(d.vault, false);
        reg.register(d.mirror, false);
        reg.register(d.circle, false);
        reg.register(d.bidCircle, false);
        reg.register(d.reputation, false);
        reg.register(d.stakeAmm, false);
    }

    function _manage(AdminRegistry reg, address contract_, bool roleWhitelisted, bytes32 role) internal {
        // The registry must hold DEFAULT_ADMIN_ROLE on the contract to act on its behalf.
        IAccessControlLike(contract_).grantRole(IAccessControlLike(contract_).DEFAULT_ADMIN_ROLE(), address(reg));
        // Revoke the SENDER's own copy (not vm.addr(PRIVATE_KEY): under forge script --broadcast
        // the constructor runs as tx.origin, which can differ when PRIVATE_KEY isn't anvil's
        // account 0). With both holders present, OZ v5 AccessControl's hasRole() is satisfied by
        // ANY holder, so "deployer still holds DEFAULT_ADMIN" becomes unobservable; registry-only
        // after this handover.
        IAccessControlLike(contract_).revokeRole(IAccessControlLike(contract_).DEFAULT_ADMIN_ROLE(), tx.origin);
        reg.register(contract_, roleWhitelisted);
        if (roleWhitelisted) {
            reg.whitelistRole(contract_, role);
        }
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
        console.log("RentalVault:", d.rental);
        console.log("SwapVault:", d.swap);
        console.log("TaskVault:", d.task);
        console.log("SubscriptionVault:", d.subscription);
        console.log("BidCircle:", d.bidCircle);
        console.log("DealTemplateRegistry:", d.dealTemplate);
        console.log("StakeTradePolicy:", d.stakePolicy);
        console.log("StakeSecondaryZone:", d.stakeZone);
        console.log("CountryBadge:", d.countryBadge);
        console.log("JurisdictionEscalationManager:", d.jurisdiction);
        console.log("AdminRegistry:", d.adminRegistry);
    }
}
