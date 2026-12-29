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
/// honest zeros — migrated listings earn trust when escrow deals settle.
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

/// The connected wallet's own BuyChat business — only returned when the
/// wallet claimed a legacy profile by OTP. Anonymous visitors see nothing
/// migrated; the front shows the sample catalog until verified.
export function useCatalog(wallet?: string | null) {
  const [shop, setShop] = useState<CatalogShop | null>(null);
  const [products, setProducts] = useState<MigratedProduct[]>([]);
  const [bound, setBound] = useState(false);

  useEffect(() => {
    if (!INDEXER_URL || !wallet) { setShop(null); setProducts([]); setBound(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${INDEXER_URL}/api/v1/me?wallet=${encodeURIComponent(wallet)}`, { cache: "no-store" });
        if (!res.ok) throw new Error(`indexer ${res.status}`);
        const data = (await res.json()) as { bound: boolean; shop: CatalogShop | null; products: MigratedProduct[] };
        if (cancelled) return;
        setBound(Boolean(data.bound));
        setShop(data.shop ?? null);
        setProducts(data.products ?? []);
      } catch {
        if (!cancelled) { setBound(false); setShop(null); setProducts([]); }
      }
    })();
    return () => { cancelled = true; };
  }, [wallet]);

  return { shop, products, bound };
}
