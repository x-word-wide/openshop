"use client";

import "@rainbow-me/rainbowkit/styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WagmiProvider } from "wagmi";
import { RainbowKitProvider, getDefaultConfig } from "@rainbow-me/rainbowkit";
import { defineChain } from "viem";
import { baseSepolia } from "viem/chains";
import { CHAIN_ID, RPC_URL } from "@/lib/contracts";
import { AuthRedirectHandler } from "@/components/AuthRedirectHandler";

const localChain = defineChain({
  id: CHAIN_ID,
  name: "OpenShop Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

// WalletConnect project id (free from cloud.walletconnect.com). The injected connector
// (desktop MetaMask / mobile in-app browser) works without it.
const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "00000000000000000000000000000000";

const config = getDefaultConfig({
  appName: "OpenShop",
  projectId,
  chains: [CHAIN_ID === 84532 ? baseSepolia : localChain, baseSepolia],
  ssr: true,
});

const queryClient = new QueryClient();

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider>
          <AuthRedirectHandler />
          {children}
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
