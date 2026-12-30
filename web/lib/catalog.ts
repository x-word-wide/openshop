// OpenShop product catalog data model + in-repo sample seed data (build plan §4.14/§5.1).
//
// This is a demo/seed catalog that renders with no backend. Production listings come from
// published storefronts (IPFS contenthash on the Resolver) and are ranked by the indexer on
// KYC tier, staked bonds and settled-escrow volume - never from this in-repo array.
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
  priceKobo: Kobo; // integer kobo - NEVER float, NEVER rounded
  currency: "NGN";
  category: ProductCategory;
  state: string; // Nigerian state (geo filter), e.g. "Lagos"
  images: string[]; // gateway/remote URLs; empty array -> empty image state
  description: string;
  // TrustPanel fields (§4.3) - no invented ratings.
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
