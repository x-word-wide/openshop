// Storefront publish (build plan §4.14 / §4.2): build the storefront JSON, derive its IPFS
// contenthash, and write it to the Resolver via `setContentHash`. Guarded to no-op when the
// Resolver is not deployed or no wallet is connected.
//
// The EIP-1577 contenthash encoding (`0xe3 || len || CID bytes`) mirrors
// `services/ipfs/contenthash.mjs`. With no live pin available we hash the JSON with SHA-256
// and use those bytes as the (deterministic, offline) CID — the same fallback that module
// uses, so this remains testable without a running IPFS node.

import { bytesToHex, type Address, type Hex } from "viem";
import { CONTRACTS, isDeployed, resolverAbi } from "@/lib/contracts";
import type { Product } from "@/lib/catalog";

/// The minimum wallet-client surface needed to write the contenthash — the wagmi
/// `useWalletClient()` value satisfies this (its `writeContract` is already bound to the
/// connected chain).
type StorefrontWriter = {
  writeContract: (args: {
    address: Address;
    abi: typeof resolverAbi;
    functionName: "setContentHash";
    account: Address;
    args: [string, Hex];
  }) => Promise<Hex>;
};

export const STOREFRONT_SCHEMA = "openshop-storefront-v1";

/// A minimal storefront entry — exactly what goes in the pinned JSON. Money stays integer
/// kobo and is serialized as a string so bigint never leaks into JSON.
export type StorefrontEntry = {
  id: string;
  name: string;
  priceKobo: string; // integer kobo, as a JSON-safe string
  currency: "NGN";
  category: string;
  state: string;
  images: string[];
  description: string;
};

export function toStorefrontEntry(p: Product): StorefrontEntry {
  return {
    id: p.id,
    name: p.name,
    priceKobo: BigInt(p.priceKobo).toString(),
    currency: p.currency,
    category: p.category,
    state: p.state,
    images: p.images,
    description: p.description,
  };
}

/// EIP-1577 IPFS contenthash: 0xe3 (IPFS proto) || single-byte length || CID bytes.
export function encodeIpfsContenthash(cidBytes: Uint8Array): Hex {
  const len = cidBytes.length.toString(16).padStart(2, "0");
  return `0xe3${len}${bytesToHex(cidBytes).slice(2)}`;
}

/// Deterministic contenthash for a storefront. Pass a `pin` function returning raw CIDv1
/// bytes to use a real IPFS CID; otherwise we hash the JSON with SHA-256 (offline fallback,
/// identical in spirit to `services/ipfs/contenthash.mjs`).
export async function storefrontContenthash(
  entries: StorefrontEntry[],
  pin?: (json: string) => Promise<Uint8Array>,
): Promise<Hex> {
  const json = JSON.stringify({ schema: STOREFRONT_SCHEMA, entries });
  if (pin) return encodeIpfsContenthash(await pin(json));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(json),
  );
  return encodeIpfsContenthash(new Uint8Array(digest));
}

export type PublishResult = {
  contenthash: Hex;
  txHash: Hex | null; // null when skipped
  skipped: boolean; // true when the Resolver is not deployed / no wallet
};

/// Publish a storefront to the Resolver. No-ops (returns `skipped`) when the Resolver is not
/// deployed — the contenthash is still computed so callers can show it.
export async function publishStorefront(opts: {
  handle: string;
  entries: StorefrontEntry[];
  account: Address;
  walletClient: StorefrontWriter | undefined;
}): Promise<PublishResult> {
  const contenthash = await storefrontContenthash(opts.entries);

  if (!isDeployed(CONTRACTS.resolver) || !opts.walletClient) {
    return { contenthash, txHash: null, skipped: true };
  }

  const txHash = await opts.walletClient.writeContract({
    address: CONTRACTS.resolver,
    abi: resolverAbi,
    functionName: "setContentHash",
    account: opts.account,
    args: [opts.handle, contenthash],
  });

  return { contenthash, txHash, skipped: false };
}
