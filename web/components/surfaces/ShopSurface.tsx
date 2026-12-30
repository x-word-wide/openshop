"use client";

import { useState } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import BrowseSurface from "./shop/BrowseSurface";
import DealsSurface from "./shop/DealsSurface";
import RentalsSurface from "./shop/RentalsSurface";
import SwapsSurface from "./shop/SwapsSurface";
import TasksSurface from "./shop/TasksSurface";
import SubscriptionsSurface from "./shop/SubscriptionsSurface";

export type ShopTab =
  | "browse"
  | "deals"
  | "rentals"
  | "swaps"
  | "tasks"
  | "subscriptions";

const TABS: { id: ShopTab; label: string }[] = [
  { id: "browse", label: "Browse" },
  { id: "deals", label: "Deals" },
  { id: "rentals", label: "Rentals" },
  { id: "swaps", label: "Swaps" },
  { id: "tasks", label: "Tasks" },
  { id: "subscriptions", label: "Subscriptions" },
];

/// Shop surface (UI §5) - segmented into the storefront browser (Browse, default) and the
/// deal kinds: escrow deals, rentals, swaps and tasks. Each sub-surface reads its own vault.
export default function ShopSurface({
  tab: controlledTab,
  onTab,
}: {
  tab?: ShopTab;
  onTab?: (t: ShopTab) => void;
} = {}) {
  const [internalTab, setInternalTab] = useState<ShopTab>("browse");
  const tab = controlledTab ?? internalTab;
  const setTab = onTab ?? setInternalTab;

  return (
    <div className="space-y-5">
      <SegmentedControl options={TABS} value={tab} onChange={setTab} />
      {tab === "browse" && <BrowseSurface />}
      {tab === "deals" && <DealsSurface />}
      {tab === "rentals" && <RentalsSurface />}
      {tab === "swaps" && <SwapsSurface />}
      {tab === "tasks" && <TasksSurface />}
      {tab === "subscriptions" && <SubscriptionsSurface />}
    </div>
  );
}
