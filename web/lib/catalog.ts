// OpenShop product catalog data model + in-repo sample seed data (build plan §4.14/§5.1).
//
// This is a demo/seed catalog that renders with no backend. Production listings come from
// published storefronts (IPFS contenthash on the Resolver) and are ranked by the indexer on
// KYC tier, staked bonds and settled-escrow volume — never from this in-repo array.
//
// Money is integer kobo (NEVER float); render via `formatNaira` / `koboToNaira`.

import type { Kobo } from "@/lib/money-format";

export type KYC_TIER = "none" | "tier1" | "tier2" | "tier3";

export type ProductCategory =
  | "fashion"
  | "electronics"
  | "home"
  | "food"
  | "services";

/// Stake ticker for a seller's @handle (§4.3): exact price + signed change in bps.
export type Ticker = {
  priceKobo: Kobo; // e.g. 71 NGN == 7100 kobo
  changeBps: number; // e.g. +240 == +2.4%, -90 == -0.9%
};

export type Product = {
  id: string;
  handle: string; // normalized @handle (lowercase a-z 0-9 _), no leading "@"
  name: string;
  priceKobo: Kobo; // integer kobo — NEVER float, NEVER rounded
  currency: "NGN";
  category: ProductCategory;
  state: string; // Nigerian state (geo filter), e.g. "Lagos"
  images: string[]; // gateway/remote URLs; empty array -> empty image state
  description: string;
  // TrustPanel fields (§4.3) — no invented ratings.
  kycTier: KYC_TIER;
  countryCode: string; // e.g. "NG"
  settledEscrows: number;
  upheldDisputes: number;
  bondKobo: Kobo; // active reputation bond
  ticker: Ticker;
};

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  fashion: "Fashion",
  electronics: "Electronics",
  home: "Home",
  food: "Food",
  services: "Services",
};

// Sample seed data — demo only, clearly not a live catalog. Images are representative
// remote photos; `ui/ProductImage` degrades gracefully (skeleton -> image / error / empty).
export const SAMPLE_CATALOG: Product[] = [
  {
    id: "ankara-gown",
    handle: "kemi",
    name: "Hand-finished Ankara gown",
    priceKobo: 2_400_000n, // 24,000 NGN
    currency: "NGN",
    category: "fashion",
    state: "Lagos",
    images: [
      "https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=800&q=80",
    ],
    description: "Tailored Ankara gown, hand-finished with a matching headwrap.",
    kycTier: "tier2",
    countryCode: "NG",
    settledEscrows: 142,
    upheldDisputes: 0,
    bondKobo: 5_000_000n, // 50,000 NGN
    ticker: { priceKobo: 7_100n, changeBps: 240 }, // 71 NGN +2.4%
  },
  {
    id: "leather-tote",
    handle: "lagosleather",
    name: "Full-grain leather tote bag",
    priceKobo: 1_850_000n, // 18,500 NGN
    currency: "NGN",
    category: "fashion",
    state: "Lagos",
    images: [
      "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=800&q=80",
    ],
    description: "Vegetable-tanned full-grain leather tote, brass hardware, cotton lining.",
    kycTier: "tier1",
    countryCode: "NG",
    settledEscrows: 38,
    upheldDisputes: 1,
    bondKobo: 2_000_000n, // 20,000 NGN
    ticker: { priceKobo: 4_100n, changeBps: 120 }, // 41 NGN +1.2%
  },
  {
    id: "camera-kit",
    handle: "studioabj",
    name: "Mirrorless camera body + 50mm lens",
    priceKobo: 45_000_000n, // 450,000 NGN
    currency: "NGN",
    category: "electronics",
    state: "Abuja",
    images: [
      "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80",
    ],
    description: "Used mirrorless body with a fast 50mm prime; shutter count disclosed at deal.",
    kycTier: "tier2",
    countryCode: "NG",
    settledEscrows: 57,
    upheldDisputes: 0,
    bondKobo: 8_000_000n, // 80,000 NGN
    ticker: { priceKobo: 12_600n, changeBps: 410 }, // 126 NGN +4.1%
  },
  {
    id: "rice-50kg",
    handle: "abujafoods",
    name: "50kg bag of long-grain rice",
    priceKobo: 6_200_000n, // 62,000 NGN
    currency: "NGN",
    category: "food",
    state: "Kano",
    images: [
      "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=800&q=80",
    ],
    description: "Sealed 50kg bag of long-grain parboiled rice, delivered from a verified wholesaler.",
    kycTier: "tier1",
    countryCode: "NG",
    settledEscrows: 210,
    upheldDisputes: 0,
    bondKobo: 3_000_000n, // 30,000 NGN
    ticker: { priceKobo: 5_800n, changeBps: -90 }, // 58 NGN -0.9%
  },
];
