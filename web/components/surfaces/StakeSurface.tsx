"use client";

import { Lock, ChartLineUp } from "@phosphor-icons/react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { StatusPill } from "@/components/ui/StatusPill";

/// Stake surface (UI §6). The on-chain Stake contracts (StakeMarketFactory, StakeAMM,
/// StakeTradePolicy) are built and tested; the web ABIs + market indexer are the wiring
/// remaining before this surface shows live markets. This renders the designed market
/// card with the mandatory blind badge.
export default function StakeSurface() {
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm text-ink-2">
        <ChartLineUp size={16} />
        Reputation markets. Aggregate view; blind until settlement.
      </div>

      <Card className="p-5">
        <CardHeader title="Markets" />
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <MarketCard />
          <MarketCard />
        </div>
      </Card>

      <Card className="border-dashed p-5">
        <CardHeader title="My blind pick" />
        <p className="mt-2 text-sm text-ink-2">
          Commit a direction + amount to see your locked position here. No order-level data
          is rendered during the blind window.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled>Commit YES</Button>
          <Button variant="secondary" disabled>Commit NO</Button>
        </div>
      </Card>
    </div>
  );
}

function MarketCard() {
  return (
    <div className="rounded-xl border border-line p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">@kemi on-time ≥95% (Oct)</p>
          <p className="mt-1 text-xs text-ink-2">30+ escrows · closes in 12d</p>
        </div>
        <StatusPill icon="lock" tone="neutral">Blind until settlement</StatusPill>
      </div>
      <div className="mt-4 flex items-end justify-between">
        <div>
          <p className="font-mono text-2xl font-medium tabular-nums">71 NGN</p>
          <p className="text-xs text-positive">+2.4%</p>
        </div>
        <div className="text-right text-xs text-ink-2">
          <p>Spread 71 / 29</p>
          <p>Volume 2.1m NGN</p>
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Button size="sm" className="flex-1" disabled>Commit YES</Button>
        <Button size="sm" variant="secondary" className="flex-1" disabled>Commit NO</Button>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-ink-2">
        <Lock size={13} /> Blind badge is mandatory — access-control based, not cryptographic.
      </p>
    </div>
  );
}
