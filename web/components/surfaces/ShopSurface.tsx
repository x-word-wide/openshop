"use client";

import { useState } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import DealsSurface from "./shop/DealsSurface";
import RentalsSurface from "./shop/RentalsSurface";
import SwapsSurface from "./shop/SwapsSurface";
import TasksSurface from "./shop/TasksSurface";
import SubscriptionsSurface from "./shop/SubscriptionsSurface";

type ShopTab = "deals" | "rentals" | "swaps" | "tasks" | "subscriptions";

const TABS: { id: ShopTab; label: string }[] = [
  { id: "deals", label: "Deals" },
  { id: "rentals", label: "Rentals" },
  { id: "swaps", label: "Swaps" },
  { id: "tasks", label: "Tasks" },
  { id: "subscriptions", label: "Subscriptions" },
];

/// Shop surface (UI §5) — segmented into the four deal kinds: escrow deals, rentals,
/// swaps and tasks. Each sub-surface reads its own on-chain vault.
export default function ShopSurface() {
  const [tab, setTab] = useState<ShopTab>("deals");

  return (
    <div className="space-y-5">
      <SegmentedControl options={TABS} value={tab} onChange={setTab} />
      {tab === "deals" && <DealsSurface />}
      {tab === "rentals" && <RentalsSurface />}
      {tab === "swaps" && <SwapsSurface />}
      {tab === "tasks" && <TasksSurface />}
      {tab === "subscriptions" && <SubscriptionsSurface />}
    </div>
  );
}
