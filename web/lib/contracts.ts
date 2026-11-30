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

// Chain — default to local Anvil (31337); override for Base Sepolia (84532) via env.
export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? 31337);
export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "http://localhost:8545";

const env = (k: string, d: string) => (process.env[k] ?? d) as Address;

// Deterministic Anvil addresses from `forge script script/Deploy.s.sol:Deploy --broadcast`
// (deployer = anvil account 0). Override per-deployment with NEXT_PUBLIC_*.
export const CONTRACTS: Record<string, Address> = {
  escrow: env("NEXT_PUBLIC_ESCROW", "0x5FbDB2315678afecb367f032d93F642f64180aa3"),
  kyc: env("NEXT_PUBLIC_KYC", "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512"),
  resolver: env("NEXT_PUBLIC_RESOLVER", "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0"),
  config: env("NEXT_PUBLIC_CONFIG", "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9"),
  policy: env("NEXT_PUBLIC_POLICY", "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9"),
  foodbarn: env("NEXT_PUBLIC_FOODBARN", "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707"),
  mirror: env("NEXT_PUBLIC_MIRROR", "0x0165878A594ca255338adfa4d48449f69242Eb8F"),
  slotTrade: env("NEXT_PUBLIC_SLOTTRADE", "0x0000000000000000000000000000000000000000"),
  hubRedemption: env("NEXT_PUBLIC_HUBREDEMPTION", "0x0000000000000000000000000000000000000000"),
  circle: env("NEXT_PUBLIC_CIRCLE", "0x0000000000000000000000000000000000000000"),
};

export const EMPTY_BYTES32 = ("0x" + "0".repeat(64)) as `0x${string}`;

export function nairaToKobo(naira: string): bigint {
  const n = Number(naira);
  if (!Number.isFinite(n) || n <= 0) return 0n;
  return BigInt(Math.round(n * 100));
}

export function koboToNaira(kobo: bigint): string {
  return (Number(kobo) / 100).toLocaleString("en-NG", {
    maximumFractionDigits: 2,
  });
}
