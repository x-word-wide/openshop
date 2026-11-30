import type { Abi, Address } from "viem";
import escrowAbiJson from "../abi/EscrowVault.json";
import foodbarnAbiJson from "../abi/FoodBarnVault.json";
import kycAbiJson from "../abi/KYCRegistry.json";
import resolverAbiJson from "../abi/Resolver.json";
import cfgAbiJson from "../abi/ProtocolConfig.json";
import policyAbiJson from "../abi/PolicyAdapter.json";
import mirrorAbiJson from "../abi/ReceiptMirrorAdapter.json";

export const escrowAbi = escrowAbiJson as Abi;
export const foodbarnAbi = foodbarnAbiJson as Abi;
export const kycAbi = kycAbiJson as Abi;
export const resolverAbi = resolverAbiJson as Abi;
export const cfgAbi = cfgAbiJson as Abi;
export const policyAbi = policyAbiJson as Abi;
export const mirrorAbi = mirrorAbiJson as Abi;

// WalletConnect project id — create one free at cloud.walletconnect.com and paste it here.
export const WC_PROJECT_ID = "00000000000000000000000000000000";

// Chain — default local Anvil; switch to 84532 (Base Sepolia) for a public testnet.
export const CHAIN_ID = 31337;
export const RPC_URL = "http://localhost:8545";

// Deterministic Anvil addresses (forge script script/Deploy.s.sol). Override for a live chain.
export const CONTRACTS: Record<string, Address> = {
  escrow: "0x5FbDB2315678afecb367f032d93F642f64180aa3",
  kyc: "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  resolver: "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
  config: "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9",
  policy: "0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9",
  foodbarn: "0x5FC8d32690cc91D4c39d9d3abcBD16989F875707",
  mirror: "0x0165878A594ca255338adfa4d48449f69242Eb8F",
};

export const EMPTY_BYTES32 = ("0x" + "0".repeat(64)) as `0x${string}`;

export function nairaToKobo(naira: string): bigint {
  const n = Number(naira);
  if (!Number.isFinite(n) || n <= 0) return 0n;
  return BigInt(Math.round(n * 100));
}

export function koboToNaira(kobo: bigint): string {
  return (Number(kobo) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}
