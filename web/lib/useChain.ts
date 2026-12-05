"use client";

import { useAccount, useWalletClient, usePublicClient } from "wagmi";

/// Shared wallet/chain readiness. Each surface reads its own on-chain state and performs
/// its own writes; this hook just centralises the "are we connected" check.
export function useChain() {
  const { address: account, isConnected } = useAccount();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();
  const ready = Boolean(account && walletClient && publicClient);
  return { account, isConnected, walletClient, publicClient, ready };
}
