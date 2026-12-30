// Read client for the OpenShop indexer (`services/indexer/server.mjs`).
//
// The app treats the indexer as the "main system" read layer: the wallet's NGN balance and
// a time-ordered activity feed. It is a projection of chain events, never a source of
// truth for money - signing and balances still resolve on-chain.

import { INDEXER_URL } from "./contracts";

export interface WalletBalance {
  available: string;
  foodPool: string;
  foodOnly: string;
  pendingFee: string;
  refunded: string;
  lockedKobo: string;
}

export interface ActivityItem {
  id: string;
  surface: string;
  event: string;
  label: string;
  addresses: string[];
  amountKobo: string | null;
  block: string;
  tx: string;
}

export interface WalletSnapshot {
  address: string;
  balance: WalletBalance;
  activity: ActivityItem[];
}

export interface HealthSnapshot {
  ok: boolean;
  scannedTo: string;
  eventCount: number;
}

function base(): string {
  return INDEXER_URL.replace(/\/+$/, "");
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(`${base()}${path}`);
  if (!response.ok) throw new Error(`Indexer returned ${response.status}.`);
  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthSnapshot> {
  return getJson<HealthSnapshot>("/healthz");
}

export function fetchWallet(address: string, limit = 25): Promise<WalletSnapshot> {
  return getJson<WalletSnapshot>(`/api/v1/wallet/${address}?limit=${limit}`);
}

export function fetchActivity(limit = 25): Promise<{ activity: ActivityItem[] }> {
  return getJson<{ activity: ActivityItem[] }>(`/api/v1/activity?limit=${limit}`);
}

export interface CatalogShop {
  id: string;
  name: string | null;
  slug: string | null;
  ownerHandle: string | null;
  city: string | null;
  state: string | null;
}

export interface CatalogProduct {
  id: string;
  shopId: string | null;
  title: string | null;
  description: string | null;
  priceKobo: string;
  images: string[];
  city: string | null;
  state: string | null;
  categoryName: string | null;
  categorySlug: string | null;
}

export interface CatalogCategory {
  name: string;
  slug: string;
  count: number;
}

/// Real BuyChat listings and shops from the catalog API. No sample products.
export async function fetchCatalog(): Promise<{
  products: CatalogProduct[];
  shops: CatalogShop[];
}> {
  const [p, s] = await Promise.all([
    getJson<{ products: CatalogProduct[] }>('/api/v1/products'),
    getJson<{ shops: CatalogShop[] }>('/api/v1/shops'),
  ]);
  return { products: p.products ?? [], shops: s.shops ?? [] };
}

export async function fetchCategories(): Promise<CatalogCategory[]> {
  const res = await getJson<{ categories: CatalogCategory[] }>("/api/v1/categories");
  return res.categories ?? [];
}

export default { fetchHealth, fetchWallet, fetchActivity, fetchCatalog, fetchCategories };
