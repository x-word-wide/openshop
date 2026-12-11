// Chain + client setup for OpenShop mobile (Base Sepolia).
// Extracted from the legacy App.tsx so screens share one source of truth.

import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  defineChain,
  type Address,
  type Hex,
} from "viem";
import { CHAIN_ID, RPC_URL } from "../contracts";

export const chain = defineChain({
  id: CHAIN_ID,
  name: "OpenShop",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

export const publicClient = createPublicClient({
  chain,
  transport: http(RPC_URL),
});

/// Build a wallet client bound to an EIP-1193 provider (WalletConnect).
/// Only call when the wallet is connected — the provider is null otherwise.
export function walletClientFor(provider: unknown) {
  return createWalletClient({
    chain,
    transport: custom(provider as any),
  });
}

/// Build a wallet client for a local signer (the Face ID device key).
export function localWalletClient(account: any) {
  return createWalletClient({
    account,
    chain,
    transport: http(RPC_URL),
  });
}

export type { Address, Hex };
