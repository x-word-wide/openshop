"use client";

import { WagmiProvider } from "wagmi";
import { RainbowKitProvider, getDefaultConfig } from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { defineChain } from "viem";
import { baseSepolia } from "viem/chains";
import type { ReactNode } from "react";
import { CHAIN_ID } from "@/lib/contracts";

const localChain = defineChain({
  id: CHAIN_ID,
  name: "OpenShop Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_RPC_URL ?? "http://localhost:8545"] } },
});

// WalletConnect project id (free from cloud.walletconnect.com). The injected connector 
// (desktop MetaMask / mobile in-app browser) works without it. 
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "000000000000";

const config = getDefaultConfig({
  appName: "BuyChat",
  projectId,
  chains: [CHAIN_ID === 84532 ? baseSepolia : localChain, baseSepolia],
});

export default function WalletProviders({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={config}>
      <RainbowKitProvider>{children}</RainbowKitProvider>
    </WagmiProvider>
  );
}
