"use client";

import { useMemo, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import {
  RainbowKitProvider,
  getDefaultConfig,
  lightTheme,
  darkTheme,
} from "@rainbow-me/rainbowkit";
import "@rainbow-me/rainbowkit/styles.css";
import { defineChain } from "viem";
import { baseSepolia } from "viem/chains";
import { CHAIN_ID } from "@/lib/contracts";
import { useThemeMode } from "@/lib/useThemeMode";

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

const brandTheme = {
  borderRadius: "large" as const,
};

const lightBrandTheme = lightTheme({
  ...brandTheme,
  accentColor: "#B04A2F",
  accentColorForeground: "#FFFFFF",
  overlayBlur: "small",
});

const darkBrandTheme = darkTheme({
  ...brandTheme,
  accentColor: "#D4785C",
  accentColorForeground: "#141110",
  overlayBlur: "small",
});

export default function WalletProviders({ children }: { children: ReactNode }) {
  const mode = useThemeMode();
  const theme = useMemo(
    () => (mode === "dark" ? darkBrandTheme : lightBrandTheme),
    [mode],
  );
  return (
    <WagmiProvider config={config}>
      <RainbowKitProvider theme={theme} modalSize="compact">
        {children}
      </RainbowKitProvider>
    </WagmiProvider>
  );
}
