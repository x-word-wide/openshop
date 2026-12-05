"use client";

import { useState } from "react";
import AppShell, { type TabId } from "@/components/shell/AppShell";
import ShopSurface from "@/components/surfaces/ShopSurface";
import StakeSurface from "@/components/surfaces/StakeSurface";
import FoodBarnSurface from "@/components/surfaces/FoodBarnSurface";

export default function Page() {
  const [tab, setTab] = useState<TabId>("shop");

  return (
    <AppShell active={tab} onTab={setTab}>
      {tab === "shop" && <ShopSurface />}
      {tab === "stake" && <StakeSurface />}
      {tab === "foodbarn" && <FoodBarnSurface />}
    </AppShell>
  );
}
