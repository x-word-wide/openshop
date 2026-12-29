import type { Abi, Address } from "viem";

import escrowAbiJson from "@/abi/EscrowVault.json";
import mirrorAbiJson from "@/abi/ReceiptMirrorAdapter.json";
import kycAbiJson from "@/abi/KYCRegistry.json";
import resolverAbiJson from "@/abi/Resolver.json";
import cfgAbiJson from "@/abi/ProtocolConfig.json";
import policyAbiJson from "@/abi/PolicyAdapter.json";
import foodbarnAbiJson from "@/abi/FoodBarnVault.json";
import slotTradeAbiJson from "@/abi/SlotTrade.json";
import hubRedemptionAbiJson from "@/abi/HubRedemption.json";
import circleAbiJson from "@/abi/Circle.json";
import rentalAbiJson from "@/abi/RentalVault.json";
import swapAbiJson from "@/abi/SwapVault.json";
import taskAbiJson from "@/abi/TaskVault.json";
import subscriptionAbiJson from "@/abi/SubscriptionVault.json";
import bidCircleAbiJson from "@/abi/BidCircle.json";
import stakeFactoryAbiJson from "@/abi/StakeMarketFactory.json";
import stakeAmmAbiJson from "@/abi/StakeAMM.json";
import stakePolicyAbiJson from "@/abi/StakeTradePolicy.json";
import dealTemplateAbiJson from "@/abi/DealTemplateRegistry.json";
import countryBadgeAbiJson from "@/abi/CountryBadge.json";
import jurisdictionAbiJson from "@/abi/JurisdictionEscalationManager.json";
import accountAbiJson from "@/abi/OpenShopAccount.json";
import accountFactoryAbiJson from "@/abi/OpenShopAccountFactory.json";
import paymasterAbiJson from "@/abi/OpenShopPaymaster.json";
import reputationStakeAbiJson from "@/abi/ReputationStake.json";
import adminRegistryAbiJson from "@/abi/AdminRegistry.json";

export const escrowAbi = escrowAbiJson as Abi;
export const mirrorAbi = mirrorAbiJson as Abi;
export const kycAbi = kycAbiJson as Abi;
export const resolverAbi = resolverAbiJson as Abi;
export const cfgAbi = cfgAbiJson as Abi;
export const policyAbi = policyAbiJson as Abi;
export const foodbarnAbi = foodbarnAbiJson as Abi;
export const slotTradeAbi = slotTradeAbiJson as Abi;
export const hubRedemptionAbi = hubRedemptionAbiJson as Abi;
export const circleAbi = circleAbiJson as Abi;
export const rentalAbi = rentalAbiJson as Abi;
export const swapAbi = swapAbiJson as Abi;
export const taskAbi = taskAbiJson as Abi;
export const subscriptionAbi = subscriptionAbiJson as Abi;
export const bidCircleAbi = bidCircleAbiJson as Abi;
export const stakeFactoryAbi = stakeFactoryAbiJson as Abi;
export const stakeAmmAbi = stakeAmmAbiJson as Abi;
export const stakePolicyAbi = stakePolicyAbiJson as Abi;
export const dealTemplateAbi = dealTemplateAbiJson as Abi;
export const countryBadgeAbi = countryBadgeAbiJson as Abi;
export const jurisdictionAbi = jurisdictionAbiJson as Abi;
export const accountAbi = accountAbiJson as Abi;
export const accountFactoryAbi = accountFactoryAbiJson as Abi;
export const paymasterAbi = paymasterAbiJson as Abi;
export const reputationStakeAbi = reputationStakeAbiJson as Abi;
export const adminRegistryAbi = adminRegistryAbiJson as Abi;

// Chain — default to local Anvil (31337); override for Base Sepolia (84532) via env.
export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);
export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "http://localhost:8545";

// Next only inlines NEXT_PUBLIC_* env vars that are accessed as literal property
// expressions (e.g. `process.env.NEXT_PUBLIC_ESCROW`). A dynamic `process.env[k]`
// lookup is not replaced in the browser bundle, so pass each literal access into
// this helper rather than looking env up by variable name.
const envAddress = (v: string | undefined, d: string) => (v ?? d) as Address;

// Deterministic local Anvil addresses from `scripts/dev.sh` (EntryPoint first, then
// Deploy.s.sol). Override per-deployment with NEXT_PUBLIC_* in web/.env.local.
export const CONTRACTS: Record<string, Address> = {
  escrow: envAddress(process.env.NEXT_PUBLIC_ESCROW, "0xe7f1725e7734ce288f8367e1bb143e90bb3f0512"),
  kyc: envAddress(process.env.NEXT_PUBLIC_KYC, "0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0"),
  resolver: envAddress(process.env.NEXT_PUBLIC_RESOLVER, "0xcf7ed3acca5a467e9e704c703e8d87f634fb0fc9"),
  config: envAddress(process.env.NEXT_PUBLIC_CONFIG, "0xdc64a140aa3e981100a9beca4e685f962f0cf6c9"),
  policy: envAddress(process.env.NEXT_PUBLIC_POLICY, "0x5fc8d32690cc91d4c39d9d3abcbd16989f875707"),
  foodbarn: envAddress(process.env.NEXT_PUBLIC_FOODBARN, "0x0165878a594ca255338adfa4d48449f69242eb8f"),
  mirror: envAddress(process.env.NEXT_PUBLIC_MIRROR, "0x0b306bf915c4d645ff596e518faf3f9669b97016"),
  slotTrade: envAddress(process.env.NEXT_PUBLIC_SLOTTRADE, "0xa513e6e4b8f2a923d98304ec87f64353c4d5c853"),
  hubRedemption: envAddress(process.env.NEXT_PUBLIC_HUBREDEMPTION, "0x2279b7a0a67db372996a5fab50d91eaa73d2ebe6"),
  circle: envAddress(process.env.NEXT_PUBLIC_CIRCLE, "0x8a791620dd6260079bf849dc5567adc3f2fdc318"),
  rental: envAddress(process.env.NEXT_PUBLIC_RENTAL, "0x959922be3caee4b8cd9a407cc3ac1c251c2007b1"),
  swap: envAddress(process.env.NEXT_PUBLIC_SWAP, "0x9a9f2ccfde556a7e9ff0848998aa4a0cfd8863ae"),
  task: envAddress(process.env.NEXT_PUBLIC_TASK, "0x68b1d87f95878fe05b998f19b66f4baba5de1aed"),
  subscription: envAddress(process.env.NEXT_PUBLIC_SUBSCRIPTION, "0x3aa5ebb10dc797cac828524e59a333d0a371443c"),
  bidCircle: envAddress(process.env.NEXT_PUBLIC_BIDCIRCLE, "0xc6e7df5e7b4f2a278906862b61205850344d4e7d"),
  stakeFactory: envAddress(process.env.NEXT_PUBLIC_STAKEFACTORY, "0x0dcd1bf9a1b36ce34237eeafef220932846bcd82"),
  stakeAmm: envAddress(process.env.NEXT_PUBLIC_STAKEAMM, "0x9a676e781a523b5d0c0e43731313a708cb607508"),
  stakePolicy: envAddress(process.env.NEXT_PUBLIC_STAKEPOLICY, "0x4ed7c70f96b99c776995fb64377f0d4ab3b0e1c1"),
  dealTemplate: envAddress(process.env.NEXT_PUBLIC_DEALTEMPLATE, "0x59b670e9fa9d0a427751af201d676719a970857b"),
  countryBadge: envAddress(process.env.NEXT_PUBLIC_COUNTRYBADGE, "0x0000000000000000000000000000000000000000"),
  jurisdiction: envAddress(process.env.NEXT_PUBLIC_JURISDICTION, "0xa85233c63b9ee964add6f2cffe00fd84eb32338f"),
  accountFactory: envAddress(process.env.NEXT_PUBLIC_ACCOUNTFACTORY, "0x610178da211fef7d417bc0e6fed39f05609ad788"),
  paymaster: envAddress(process.env.NEXT_PUBLIC_PAYMASTER, "0xb7f8bc63bbcad18155201308c8f3540b07f84f5e"),
  reputationStake: envAddress(process.env.NEXT_PUBLIC_REPUTATIONSTAKE, "0xa51c1fc2f0d1a1b8494ed1fe312d7c3a78ed91c0"),
  adminRegistry: envAddress(process.env.NEXT_PUBLIC_ADMIN_REGISTRY, "0x4a679253410272dd5232b3ff7cf5dbb88f295319"),
};

export const EMPTY_BYTES32 = ("0x" + "0".repeat(64)) as `0x${string}`;

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000" as Address;

export const isDeployed = (a: Address) => a !== ZERO_ADDRESS;

// Money formatters live in `money-format.ts` (integer kobo, never float). Re-exported
// here for backwards compatibility with older imports.
export { nairaToKobo, koboToNaira, formatNaira } from "./money-format";
