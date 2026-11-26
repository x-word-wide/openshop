import type { Abi, Address } from "viem";

import escrowAbiJson from "@/abi/EscrowVault.json";
import mirrorAbiJson from "@/abi/ReceiptMirrorAdapter.json";
import kycAbiJson from "@/abi/KYCRegistry.json";
import resolverAbiJson from "@/abi/Resolver.json";
import cfgAbiJson from "@/abi/ProtocolConfig.json";
import policyAbiJson from "@/abi/PolicyAdapter.json";
import foodbarnAbiJson from "@/abi/FoodBarnVault.json";

export const escrowAbi = escrowAbiJson as Abi;
export const mirrorAbi = mirrorAbiJson as Abi;
export const kycAbi = kycAbiJson as Abi;
export const resolverAbi = resolverAbiJson as Abi;
export const cfgAbi = cfgAbiJson as Abi;
export const policyAbi = policyAbiJson as Abi;
export const foodbarnAbi = foodbarnAbiJson as Abi;

// Contract addresses — set after `forge script script/Deploy.s.sol`.
export const CONTRACTS: Record<string, Address> = {
  escrow: "0x0000000000000000000000000000000000000000",
  mirror: "0x0000000000000000000000000000000000000000",
  kyc: "0x0000000000000000000000000000000000000000",
  resolver: "0x0000000000000000000000000000000000000000",
  config: "0x0000000000000000000000000000000000000000",
  policy: "0x0000000000000000000000000000000000000000",
  foodbarn: "0x0000000000000000000000000000000000000000",
};

export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL ?? "http://localhost:8545";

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
