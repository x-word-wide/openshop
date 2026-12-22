"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import NewDealFromAgentImpl from "@/components/NewDealFromAgent";

// Standalone landing page for an agent-issued sign link (`docs/AGENT.md`). Public deal 
// terms live in the URL hash; signing happens in the user's own wallet. 
// ssr:false — RainbowKit/WalletConnect touch indexedDB at module init and crash the 
// prerenderer; this page is pure client anyway (hash-parsed payload). 
const NewDealFromAgent = dynamic(() => Promise.resolve(NewDealFromAgentImpl as ComponentType), { ssr: false });

export default function Page() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <NewDealFromAgent />
    </main>
  );
}
