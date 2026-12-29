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

// Map a BuyChat category slug to the in-repo ProductCategory buckets.
// Unknown slugs fall back to "services" for non-physical kinds, else "home".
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

/// Convert a migrated BuyChat listing to the in-repo Product shape for the
/// storefront grid. Trust fields are honest zeros — migrated listings have no
/// settled escrows yet; they earn trust when deals settle on-chain.
export function toProduct(p: MigratedProduct, shop: CatalogShop | null): Product {
  return {
    id: p.id,
    handle: shop?.ownerHandle ?? shop?.slug ?? p.providerId ?? "buychat",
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

/// Load the migrated BuyChat catalog (shops + products) from the indexer.
/// Degrades gracefully: `live` is false when the indexer is offline or no
/// import has been run, and callers fall back to the in-repo sample catalog.
export function useCatalog() {
  const [products, setProducts] = useState<MigratedProduct[]>([]);
  const [shops, setShops] = useState<CatalogShop[]>([]);
  const [live, setLive] = useState(false);
  const [source, setSource] = useState<string | null>(null);

  useEffect(() => {
    if (!INDEXER_URL) return;
    let cancelled = false;
    (async () => {
      try {
        const [pr, sr] = await Promise.all([
          fetch(`${INDEXER_URL}/api/v1/products`),
          fetch(`${INDEXER_URL}/api/v1/shops`),
        ]);
        if (!pr.ok || !sr.ok) throw new Error(`indexer ${pr.status}/${sr.status}`);
        const pdata = (await pr.json()) as { products: MigratedProduct[]; source: string | null };
        const sdata = (await sr.json()) as { shops: CatalogShop[]; source: string | null };
        if (cancelled) return;
        setProducts(pdata.products ?? []);
        setShops(sdata.shops ?? []);
        setSource(pdata.source ?? sdata.source ?? null);
        setLive(true);
      } catch {
        if (!cancelled) setLive(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  return { products, shops, live, source };
}
