"use client";

import Link from "next/link";
import { useAccount } from "wagmi";
import { Storefront, Coins, ArrowUpRight, ArrowLeft } from "@phosphor-icons/react";
import { useVendor, useVendorAddress, type VendorDeal } from "@/lib/useVendor";
import { formatNaira, truncateAddress, truncateHash } from "@/lib/money-format";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConnectPrompt } from "@/components/ui/ConnectPrompt";
import { Button } from "@/components/ui/Button";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

/// Vendor dashboard (BuyChat 3.0 plan P2 §6): revenue, orders, and deal list.
///
/// All figures come from the indexer's vendor projection, which is derived from
/// on-chain escrow events. Revenue is what the chain has actually released to the
/// seller — never an optimistic figure. Degrades to an empty state when the indexer
/// isn't running or the wallet has no seller history.
export default function VendorPage() {
  const { isConnected } = useAccount();
  const address = useVendorAddress();
  const { summary, live } = useVendor(address);

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 sm:py-12">
      <Link
        href="/"
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        <ArrowLeft size={14} /> Back to shop
      </Link>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Vendor</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Vendor dashboard</h1>
          <p className="mt-1 text-sm text-ink-2">
            Your sales, derived from on-chain escrow events. The chain is the source of truth.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/vendor/products">
            <Button variant="secondary" size="sm">
              <Storefront size={14} /> Products
            </Button>
          </Link>
          <Link href="/vendor/earnings">
            <Button variant="secondary" size="sm">
              <Coins size={14} /> Earnings <ArrowUpRight size={13} />
            </Button>
          </Link>
        </div>
      </div>

      {!isConnected ? (
        <ConnectPrompt
          icon={<Storefront size={26} />}
          title="No wallet connected"
          description="Connect a wallet to view your vendor dashboard and on-chain sales."
          backHref={null}
        />
      ) : !summary ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-ink-2">
            {live ? "Loading vendor data…" : "Vendor data unavailable — the indexer is offline."}
          </p>
        </Card>
      ) : summary.orders === 0 ? (
        <Card className="p-6 text-center">
          <Storefront size={32} className="mx-auto text-ink-2" />
          <p className="mt-3 text-sm text-ink-2">
            No sales yet. When buyers fund escrow with you as the seller, your deals will appear here.
          </p>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* Revenue + order counts */}
          <div className="grid grid-cols-2 gap-4">
            <Card className="p-5">
              <CardHeader title="Revenue released" />
              <p className="mt-3 font-mono text-2xl font-semibold tabular-nums text-positive">
                {formatNaira(BigInt(summary.revenueKobo))}
              </p>
              <p className="mt-1 text-xs text-ink-2">
                Released to you on-chain. Not an estimate.
              </p>
            </Card>
            <Card className="p-5">
              <CardHeader title="Orders" />
              <p className="mt-3 font-mono text-2xl font-semibold tabular-nums">{summary.orders}</p>
              <p className="mt-1 text-xs text-ink-2">
                {formatNaira(BigInt(summary.fundedKobo))} committed by buyers
              </p>
            </Card>
          </div>

          {/* Order status breakdown */}
          <Card className="p-5">
            <CardHeader
              title="Orders by status"
              action={
                live ? (
                  <span className="inline-flex items-center gap-1 text-xs text-positive">
                    <span className="h-1.5 w-1.5 rounded-full bg-positive" /> Live
                  </span>
                ) : (
                  <span className="text-xs text-ink-2">Indexer offline</span>
                )
              }
            />
            <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatusStat label="Funded" count={summary.byStatus.funded ?? 0} tone="positive" />
              <StatusStat label="Disputed" count={summary.byStatus.disputed ?? 0} tone="negative" />
              <StatusStat label="Resolved (you)" count={summary.byStatus["resolved-seller"] ?? 0} tone="positive" />
              <StatusStat label="Resolved (buyer)" count={summary.byStatus["resolved-buyer"] ?? 0} tone="warning" />
              <StatusStat label="Refund due" count={summary.byStatus["refund-due"] ?? 0} tone="warning" />
              <StatusStat label="Refunded" count={summary.byStatus.refunded ?? 0} tone="warning" />
              <StatusStat label="Cancelled" count={summary.byStatus.cancelled ?? 0} tone="neutral" />
              <StatusStat label="Pending" count={summary.byStatus.none ?? 0} tone="neutral" />
            </dl>
          </Card>

          {/* Deal list */}
          <Card className="p-5">
            <CardHeader title="Recent deals" />
            <ul className="mt-3 divide-y divide-line">
              {summary.deals.slice(0, 20).map((deal) => (
                <DealRow key={deal.agreementId} deal={deal} />
              ))}
            </ul>
          </Card>

          <div className="flex flex-wrap gap-2">
            <Link href="/vendor/products">
              <Button variant="secondary" size="sm">
                <Storefront size={14} /> Manage products
              </Button>
            </Link>
            <Link href="/vendor/earnings">
              <Button variant="secondary" size="sm">
                <Coins size={14} /> Earnings &amp; withdrawals
              </Button>
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}

const STATUS_META: Record<
  VendorDeal["status"],
  { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" }
> = {
  none: { label: "Pending", icon: "clock", tone: "neutral" },
  funded: { label: "Escrow held", icon: "lock", tone: "positive" },
  disputed: { label: "Disputed", icon: "warning", tone: "negative" },
  "resolved-seller": { label: "Resolved — you", icon: "verified", tone: "positive" },
  "resolved-buyer": { label: "Resolved — buyer", icon: "warning", tone: "warning" },
  "refund-due": { label: "Refund due to buyer", icon: "warning", tone: "warning" },
  refunded: { label: "Refunded to buyer", icon: "warning", tone: "warning" },
  cancelled: { label: "Cancelled (unfunded)", icon: "clock", tone: "neutral" },
};

function StatusStat({
  label,
  count,
  tone,
}: {
  label: string;
  count: number;
  tone: "positive" | "warning" | "negative" | "neutral";
}) {
  const toneText =
    tone === "positive" ? "text-positive" : tone === "negative" ? "text-negative" : tone === "warning" ? "text-warning" : "text-ink-2";
  return (
    <div className="rounded-lg border border-line bg-surface-2 p-3">
      <dt className="text-xs text-ink-2">{label}</dt>
      <dd className={`mt-1 font-mono text-lg font-semibold tabular-nums ${toneText}`}>{count}</dd>
    </div>
  );
}

function DealRow({ deal }: { deal: VendorDeal }) {
  const meta = STATUS_META[deal.status];
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <Link
          href={`/deal/${deal.agreementId}`}
          className="block truncate font-mono text-sm hover:text-accent"
        >
          {truncateHash(deal.agreementId, 8)}
        </Link>
        <p className="mt-0.5 text-xs text-ink-2">
          {deal.buyer ? `Buyer ${truncateAddress(deal.buyer, 4)}` : "Buyer not indexed"}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span className="font-mono text-sm tabular-nums">
          {formatNaira(BigInt(deal.releasedKobo))}
          <span className="text-ink-2"> / {formatNaira(BigInt(deal.fundedAmountKobo))}</span>
        </span>
        <StatusPill icon={meta.icon} tone={meta.tone}>
          {meta.label}
        </StatusPill>
      </div>
    </li>
  );
}