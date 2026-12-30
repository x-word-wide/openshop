"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import { AuthRedirectHandler } from "@/components/AuthRedirectHandler";
import { SignInProvider } from "@/components/shell/SignInProvider";
import { Toaster } from "@/components/ui/Toaster";

// WalletConnect/RainbowKit touch indexedDB + localStorage at module init (via pino/idb-keyval), 
// which crashes Next's SSR prerender ("indexedDB is not defined"). Load the whole wallet 
// stack client-side only - every page that uses it is a client component anyway. 
const WalletProviders = dynamic(() => import("./wallet-providers"), { ssr: false });

export function Providers({ children }: { children: ReactNode }) {
  // One QueryClient per mount - creating it in the render body dropped the
  // whole cache (and refetched everything) on every Providers re-render.
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <WalletProviders>
        <SignInProvider>
          <AuthRedirectHandler />
          {children}
        </SignInProvider>
        <Toaster />
      </WalletProviders>
    </QueryClientProvider>
  );
}
