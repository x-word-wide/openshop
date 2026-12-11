import type { Abi, Address } from "viem";
import escrowAbiJson from "../abi/EscrowVault.json";
import foodbarnAbiJson from "../abi/FoodBarnVault.json";
import kycAbiJson from "../abi/KYCRegistry.json";
import resolverAbiJson from "../abi/Resolver.json";
import cfgAbiJson from "../abi/ProtocolConfig.json";
import policyAbiJson from "../abi/PolicyAdapter.json";
import mirrorAbiJson from "../abi/ReceiptMirrorAdapter.json";
import circleAbiJson from "../abi/Circle.json";
import slotTradeAbiJson from "../abi/SlotTrade.json";

export const escrowAbi = escrowAbiJson as Abi;
export const foodbarnAbi = foodbarnAbiJson as Abi;
export const kycAbi = kycAbiJson as Abi;
export const resolverAbi = resolverAbiJson as Abi;
export const cfgAbi = cfgAbiJson as Abi;
export const policyAbi = policyAbiJson as Abi;
export const mirrorAbi = mirrorAbiJson as Abi;
export const circleAbi = circleAbiJson as Abi;
export const slotTradeAbi = slotTradeAbiJson as Abi;

// WalletConnect (Reown) project id — from dashboard.reown.com.
export const WC_PROJECT_ID = "6485812047a9a04d8be5f1474f72a3ab";

// Chain — Base Sepolia (84532), a public testnet.
export const CHAIN_ID = 84532;
export const RPC_URL = "https://sepolia.base.org";

// Service endpoints. `EXPO_PUBLIC_*` values are inlined at build time and are public.
// On a physical device `localhost` is the phone itself — use your machine's LAN IP.
export const INDEXER_URL = process.env.EXPO_PUBLIC_INDEXER_URL || "http://localhost:3007";
export const MCP_URL = process.env.EXPO_PUBLIC_MCP_URL || "http://localhost:3011/mcp";
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL || "https://openshop.ng";
export const APP_SCHEME = "openshop";

// Base Sepolia deployment (forge script script/Deploy.s.sol:Deploy --broadcast).
export const CONTRACTS: Record<string, Address> = {
  escrow: "0xFb128C555925B39D12C6119283103A4777bb3B00",
  kyc: "0xFEA95aAacC1433aa01967DCD4aF7b1CEdB67dD7e",
  resolver: "0xc341c46B707008c63cF5990eef5Cd0704923a253",
  config: "0x14ca0C0c7Bf095bc4AF2255c2b62Fa886C092aC8",
  policy: "0x9D313e335Dd59EbEAb17B404Ca31A3d1DfdDBF55",
  foodbarn: "0x73f1741268974233C7fF08273B491f84cf9305E0",
  mirror: "0x1CA1eF8fFe5a57b16746E55807D242Cf9D81D8fD",
  slotTrade: "0xd167B5CD6835898465e49A0523e7a7d1816ef772",
  hubRedemption: "0x42Eb3C4D3f1ce0c4B20D2FA756ddDD2699932B6A",
  circle: "0xe64dF971e57c8333F677BB6c6e2bc80B047AAADA",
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

/// Integer-only kobo formatter (no float math, no rounding drift): `125050` → `₦1,250.50`.
/// Whole amounts drop the decimals: `4500000` → `₦45,000`.
export function formatKobo(kobo: string | bigint): string {
  const value = typeof kobo === "bigint" ? kobo : BigInt(kobo || "0");
  const naira = value / 100n;
  const remainder = (value % 100n).toString().padStart(2, "0");
  const grouped = naira.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return remainder === "00" ? `₦${grouped}` : `₦${grouped}.${remainder}`;
}

/// Headline money: compact above ₦1m. `₦1,250,000` → `₦1.25m`.
export function formatKoboCompact(kobo: string | bigint): string {
  const value = typeof kobo === "bigint" ? kobo : BigInt(kobo || "0");
  const naira = value / 100n;
  if (naira >= 1_000_000n) {
    const whole = naira / 1_000_000n;
    const tenths = (naira % 1_000_000n) / 100_000n;
    return `₦${whole}${tenths > 0n ? `.${tenths}` : ""}m`;
  }
  return formatKobo(value);
}

export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}

export function shortDealId(id: string): string {
  return id.length > 10 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
}
