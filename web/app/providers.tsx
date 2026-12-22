"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { CHAIN_ID, RPC_URL } from "@/lib/contracts";
import { AuthRedirectHandler } from "@/components/AuthRedirectHandler";

// WalletConnect/RainbowKit touch indexedDB + localStorage at module init (via pino/idb-keyval), 
// which crashes Next's SSR prerender ("indexedDB is not defined"). Load the whole wallet 
// stack client-side only — every page that uses it is a client component anyway. 
const WalletProviders = dynamic(() => import("./wallet-providers"), { ssr: false });

export function Providers({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient();
  return (
    <QueryClientProvider client={queryClient}>
      <WalletProviders>
        <AuthRedirectHandler />
        {children}
      </WalletProviders>
    </QueryClientProvider>
  );
}
