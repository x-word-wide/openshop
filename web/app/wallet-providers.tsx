"use client";

import type { ReactNode } from "react";
import { WagmiProvider, createConfig, http, type Transport } from "wagmi";
import { injected } from "wagmi/connectors/injected";
import { metaMask } from "wagmi/connectors/metaMask";
import { walletConnect } from "wagmi/connectors/walletConnect";
import { defineChain } from "viem";
import { baseSepolia } from "viem/chains";
import { CHAIN_ID, RPC_URL } from "@/lib/contracts";

const localChain = defineChain({
  id: CHAIN_ID,
  name: "OpenShop Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

const primaryChain =
  CHAIN_ID === baseSepolia.id
    ? { ...baseSepolia, rpcUrls: { default: { http: [RPC_URL] } } }
    : localChain;

// WalletConnect project id (free from cloud.walletconnect.com). The injected
// connector (MetaMask / EIP-6963 wallets / in-app browsers) needs no id.
const projectId =
  process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "6485812047a9a04d8be5f1474f72a3ab";

const transports: Record<number, Transport> = {
  [primaryChain.id]: http(RPC_URL),
};
if (CHAIN_ID !== baseSepolia.id) {
  transports[baseSepolia.id] = http();
}

const config = createConfig({
  chains: [primaryChain, ...(CHAIN_ID === baseSepolia.id ? [] : [baseSepolia])] as const,
  connectors: [
    // MetaMask first: EIP-6963 discovery gives it its own connector (`metaMask`)
    // so the sign-in row can be labelled and icon'd by name. `injected` is the
    // legacy `window.ethereum` fallback; WalletConnect covers mobile.
    metaMask({ shimDisconnect: true }),
    injected({ shimDisconnect: true }),
    walletConnect({ projectId, showQrModal: true }),
  ],
  transports,
});

export default function WalletProviders({ children }: { children: ReactNode }) {
  return <WagmiProvider config={config}>{children}</WagmiProvider>;
}
