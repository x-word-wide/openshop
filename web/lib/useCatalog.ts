"use client";

import { useEffect, useState } from "react";
import type { Product } from "@/lib/catalog";

export type CatalogShop = {
  id: string;
  name: string | null;
  slug: string | null;
  ownerId: string | null;
  ownerHandle: string | null;
  description: string | null;
  city: string | null;
  state: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  verificationStatus: string | null;
  productCount: number;
  createdAt: string | null;
};

export type MigratedProduct = {
  id: string;
  shopId: string | null;
  providerId: string | null;
  categoryId: string | null;
  categoryName: string | null;
  categorySlug: string | null;
  type: string | null;
  kind: string | null;
  title: string | null;
  description: string | null;
  priceKobo: string;
  originalPriceKobo: string | null;
  pricingType: string | null;
  images: string[];
  inventoryCount: number | null;
  sku: string | null;
  city: string | null;
  state: string | null;
  totalSold: number | null;
  avgRating: number | null;
  isAvailable: boolean;
  isActive: boolean;
  sourceType: string | null;
  externalPlatform: string | null;
  sourceUrl: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

const INDEXER_URL = process.env.NEXT_PUBLIC_INDEXER_URL ?? "";

// In-memory stale-while-revalidate cache, keyed by wallet. Instant paint on
// revisit; background refresh only when the cached snapshot is stale.
type CatalogSnapshot = { bound: boolean; shop: CatalogShop | null; shops: CatalogShop[]; products: MigratedProduct[] };
const CACHE_TTL_MS = 60_000;
const catalogCache = new Map<string, { at: number; snapshot: CatalogSnapshot }>();

function toProductCategory(p: MigratedProduct): Product["category"] {
  const slug = (p.categorySlug ?? "").toLowerCase();
  if (/(fashion|clothing|apparel|wear|shoe|bag|jewel|beauty|cosmetic)/.test(slug)) return "fashion";
  if (/(electronic|phone|computer|gadget|tv|audio|camera|gaming)/.test(slug)) return "electronics";
  if (/(food|grocery|restaurant|farm|produce|meal)/.test(slug)) return "food";
  if (/(service|salon|repair|clean|laundry|car|travel|ticket|event)/.test(slug)) return "services";
  if (p.kind === "service_one_time" || p.type === "service") return "services";
  if (p.kind === "food") return "food";
  return "home";
}

/// Convert a BuyChat listing to the in-repo Product shape. Trust fields are
/// honest zeros - migrated listings earn trust when escrow deals settle.
export function toProduct(p: MigratedProduct, shop: CatalogShop | null): Product {
  return {
    id: p.id,
    handle: shop?.ownerHandle ?? shop?.slug ?? "BuyChat seller",
    name: p.title ?? "Untitled listing",
    priceKobo: BigInt(p.priceKobo),
    currency: "NGN",
    category: toProductCategory(p),
    state: p.state ?? shop?.state ?? "Nigeria",
    images: p.images,
    description: p.description ?? "",
    kycTier: "none",
    countryCode: "NG",
    settledEscrows: 0,
    upheldDisputes: 0,
    bondKobo: 0n,
    ticker: { priceKobo: 0n, changeBps: 0 },
  };
}

/// The connected wallet's own BuyChat business - only returned when the
/// wallet claimed a legacy profile by OTP. Anonymous visitors see nothing
/// migrated; the front shows the sample catalog until verified.
export function useCatalog(wallet?: string | null) {
  const cacheKey = wallet ?? "";
  const cached = catalogCache.get(cacheKey);
  // Instant paint from the in-memory snapshot on revisits; `live` marks the
  // data as already usable so skeletons don't flash.
  const [shop, setShop] = useState<CatalogShop | null>(cached?.snapshot.shop ?? null);
  const [shops, setShops] = useState<CatalogShop[]>(cached?.snapshot.shops ?? []);
  const [products, setProducts] = useState<MigratedProduct[]>(cached?.snapshot.products ?? []);
  const [bound, setBound] = useState(cached?.snapshot.bound ?? false);
  const [live, setLive] = useState(Boolean(cached));

  useEffect(() => {
    if (!INDEXER_URL) return;
    // Fresh cached snapshot: keep painting it, skip the network entirely.
    const entry = catalogCache.get(cacheKey);
    if (entry && Date.now() - entry.at < CACHE_TTL_MS) {
      setBound(entry.snapshot.bound); setShop(entry.snapshot.shop);
      setShops(entry.snapshot.shops); setProducts(entry.snapshot.products); setLive(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        if (wallet) {
          const res = await fetch(`${INDEXER_URL}/api/v1/me?wallet=${encodeURIComponent(wallet)}`, { cache: "no-store" });
          if (!res.ok) throw new Error(`indexer ${res.status}`);
          const data = (await res.json()) as { bound: boolean; shop: CatalogShop | null; products: MigratedProduct[] };
          if (cancelled) return;
          setBound(Boolean(data.bound));
          if (data.bound && data.shop) {
            // Claimed: only this wallet's own business on the front.
            const snapshot: CatalogSnapshot = { bound: true, shop: data.shop, shops: [data.shop], products: data.products ?? [] };
            catalogCache.set(cacheKey, { at: Date.now(), snapshot });
            setShop(snapshot.shop); setShops(snapshot.shops); setProducts(snapshot.products); setLive(true);
            return;
          }
        }
        // Not claimed yet: show real users' products (no "migrated" branding).
        const [pr, sr] = await Promise.all([
          fetch(`${INDEXER_URL}/api/v1/products`, { cache: "no-store" }),
          fetch(`${INDEXER_URL}/api/v1/shops`, { cache: "no-store" }),
        ]);
        if (!pr.ok || !sr.ok) throw new Error(`indexer ${pr.status}/${sr.status}`);
        const pdata = (await pr.json()) as { products: MigratedProduct[] };
        const sdata = (await sr.json()) as { shops: CatalogShop[] };
        if (cancelled) return;
        const snapshot: CatalogSnapshot = { bound: false, shop: null, shops: sdata.shops ?? [], products: pdata.products ?? [] };
        catalogCache.set(cacheKey, { at: Date.now(), snapshot });
        setBound(false); setShop(null);
        setShops(snapshot.shops); setProducts(snapshot.products); setLive(true);
      } catch {
        if (!cancelled) { setLive(false); setBound(false); setShop(null); setShops([]); setProducts([]); }
      }
    })();
    return () => { cancelled = true; };
  }, [wallet, cacheKey]);

  return { shop, shops, products, bound, live };
}
