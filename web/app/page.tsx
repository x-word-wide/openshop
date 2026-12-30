"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import AppShell, { type TabId } from "@/components/shell/AppShell";
import ShopSurface, { type ShopTab } from "@/components/surfaces/ShopSurface";

// Non-default surfaces ship in their own chunks, loaded only when opened.
const StakeSurface = dynamic(() => import("@/components/surfaces/StakeSurface"));
const FoodBarnSurface = dynamic(() => import("@/components/surfaces/FoodBarnSurface"));

const SURFACES: readonly TabId[] = ["shop", "stake", "foodbarn"];
const SHOP_TABS: readonly ShopTab[] = [
  "browse",
  "deals",
  "rentals",
  "swaps",
  "tasks",
  "subscriptions",
];

/// Tabs live in the URL hash (`#/stake`, `#/shop/deals`) so a refresh keeps your
/// place, the back button walks surfaces, and every tab is linkable/shareable.
/// Hash (not search params) avoids a Suspense boundary and works identically
/// for the desktop pill nav and the mobile bottom nav - both call `goTab`.
function parseHash(): { tab: TabId; shop: ShopTab } {
  const parts = window.location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const surface = parts[0] as TabId | undefined;
  const tab = surface && SURFACES.includes(surface) ? surface : "shop";
  const sub = parts[1] as ShopTab | undefined;
  const shop = sub && SHOP_TABS.includes(sub) ? sub : "browse";
  return { tab, shop };
}

function pushHash(hash: string) {
  if (window.location.hash !== hash) window.history.pushState(null, "", hash);
}

export default function Page() {
  const [tab, setTab] = useState<TabId>("shop");
  const [shopTab, setShopTab] = useState<ShopTab>("browse");

  // Sync from the URL on mount (deep links) and on back/forward (hashchange).
  // pushState does not fire hashchange, so tab clicks stay loop-free.
  useEffect(() => {
    const sync = () => {
      const parsed = parseHash();
      setTab(parsed.tab);
      setShopTab(parsed.shop);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  const goTab = (next: TabId) => {
    setTab(next);
    pushHash(next === "shop" ? (shopTab === "browse" ? "#/shop" : `#/shop/${shopTab}`) : `#/${next}`);
  };

  const goShopTab = (next: ShopTab) => {
    setShopTab(next);
    pushHash(next === "browse" ? "#/shop" : `#/shop/${next}`);
  };

  return (
    <AppShell active={tab} onTab={goTab}>
      {tab === "shop" && <ShopSurface tab={shopTab} onTab={goShopTab} />}
      {tab === "stake" && <StakeSurface />}
      {tab === "foodbarn" && <FoodBarnSurface />}
    </AppShell>
  );
}
