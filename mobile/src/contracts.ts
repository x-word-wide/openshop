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

// WalletConnect (Reown) project id - from dashboard.reown.com.
export const WC_PROJECT_ID = "6485812047a9a04d8be5f1474f72a3ab";

// Chain - Base Sepolia (84532) by default; EXPO_PUBLIC_CHAIN_ID / EXPO_PUBLIC_RPC_URL override 
// so a local-anvil build can point at http://<lan-ip>:8545 without editing code. 
export const CHAIN_ID = Number(process.env.EXPO_PUBLIC_CHAIN_ID ?? 84532);
export const RPC_URL = process.env.EXPO_PUBLIC_RPC_URL || "https://sepolia.base.org";


// Service endpoints. `EXPO_PUBLIC_*` values are inlined at build time and are public.
// On a physical device `localhost` is the phone itself - use your machine's LAN IP.
export const INDEXER_URL = process.env.EXPO_PUBLIC_INDEXER_URL || "https://buychat.ng";
export const MCP_URL = process.env.EXPO_PUBLIC_MCP_URL || "https://buychat.ng/mcp";
export const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL || "https://buychat.ng";
export const AUTH_URL = process.env.EXPO_PUBLIC_AUTH_URL || "https://buychat.ng";
export const APP_SCHEME = "openshop";

// Deployed addresses. Defaults below = Base Sepolia; scripts/sync-local-addresses.mjs rewrites 
// them from the local anvil broadcast (run by scripts/dev.sh). Restore from git for Sepolia. 
export const CONTRACTS: Record<string, Address> = {
  escrow: "0x6b39b761b1b64c8c095bf0e3bb0c6a74705b4788",
  kyc: "0xec827421505972a2ae9c320302d3573b42363c26",
  resolver: "0x74df809b1dfc099e8cdbc98f6a8d1f5c2c3f66f8",
  config: "0x3f9a1b67f3a3548e0ea5c9eaf43a402d12b6a273",
  policy: "0xfd6d23ee2b6b136e34572fc80cbcd33e9787705e",
  foodbarn: "0x4daf17c8142a483b2e2348f56ae0f2cfdae22cee",
  mirror: "0xc0bb1650a8ea5ddf81998f17b5319afd656f4c11",
  slotTrade: "0x1d13ff25b10c9a6741dfdce229073bed652197c7",
  hubRedemption: "0x24d41dbc3d60d0784f8a937c59fbde51440d5140",
  circle: "0xc976c932092eccd8f328ffd85066c0c05ed54044",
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
