// Product image pipeline (build plan §4.7 / §5.1). Uploads/pins a `File` to a configurable
// IPFS endpoint and returns a gateway URL; falls back to a local object URL when no endpoint
// is configured (demo/local mode). The render half is `components/ui/ProductImage`.
//
// Endpoint is the standard Kubo IPFS HTTP API (`POST /api/v0/add`). Override with:
//   NEXT_PUBLIC_IPFS_ENDPOINT  (e.g. http://127.0.0.1:5001 or a Pinata-style proxy)
//   NEXT_PUBLIC_IPFS_GATEWAY   (default https://ipfs.io/ipfs/)

export const IPFS_ENDPOINT = process.env.NEXT_PUBLIC_IPFS_ENDPOINT ?? "";
export const IPFS_GATEWAY =
  process.env.NEXT_PUBLIC_IPFS_GATEWAY ?? "https://ipfs.io/ipfs/";

export type PinnedImage = {
  url: string; // gateway URL (remote) or local object URL (fallback)
  cid: string | null; // CID returned by the pinning endpoint; null for the local fallback
  local: boolean; // true when no endpoint was configured and we used an object URL
};

export function ipfsConfigured(): boolean {
  return IPFS_ENDPOINT.length > 0;
}

/// Pin a product image and return its display URL. Never fails hard: with no endpoint
/// configured it returns a local object URL so the UI still works offline.
export async function pinImage(file: File): Promise<PinnedImage> {
  if (!ipfsConfigured()) {
    return { url: URL.createObjectURL(file), cid: null, local: true };
  }

  const form = new FormData();
  form.append("file", file);

  const res = await fetch(
    `${IPFS_ENDPOINT.replace(/\/+$/, "")}/api/v0/add`,
    { method: "POST", body: form },
  );
  if (!res.ok) throw new Error(`IPFS add failed (${res.status})`);

  const data = (await res.json()) as { Hash?: string };
  if (!data.Hash) throw new Error("IPFS add returned no CID");

  return {
    url: `${IPFS_GATEWAY.replace(/\/+$/, "")}/${data.Hash}`,
    cid: data.Hash,
    local: false,
  };
}
