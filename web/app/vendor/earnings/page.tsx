"use client";

import Link from "next/link";
import { useAccount } from "wagmi";
import { Coins, ArrowDown, Warning, Clock } from "@phosphor-icons/react";
import { useVendor, useVendorAddress } from "@/lib/useVendor";
import { useWalletBalance } from "@/lib/useWallet";
import { formatNaira, truncateHash } from "@/lib/money-format";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConnectPrompt } from "@/components/ui/ConnectPrompt";

/// Vendor earnings (BuyChat 3.0 plan P2 §6): revenue released on-chain, the transaction
/// feed behind it, and a path to withdraw.
///
/// Revenue is what the chain has actually released to the seller (from the vendor
/// projection) — never an optimistic figure. Transactions come from the indexer's
/// per-address activity feed. Withdrawal itself lives on the wallet page (an on-chain
/// FoodBarnVault.refund transaction); this page links to it rather than duplicating it.
export default function VendorEarningsPage() {
  const { isConnected } = useAccount();
  const address = useVendorAddress();
  const { summary, live } = useVendor(address);
  const indexer = useWalletBalance();

  // Only escrow money-movement events belong in an earnings feed.
  const earnings = indexer.activity.filter(
    (a) => a.surface === "escrow" && a.amountKobo != null,
  );

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <Link
        href="/vendor"
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        ← Back to vendor dashboard
      </Link>
      <div className="mb-6">
        <p className="eyebrow">Vendor</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Earnings</h1>
        <p className="mt-1 text-sm text-ink-2">
          Revenue released on-chain and the transactions behind it.
        </p>
      </div>

      {!isConnected ? (
        <ConnectPrompt
          icon={<Coins size={26} />}
          title="No wallet connected"
          description="Connect a wallet to view the revenue the chain has released to you."
          backHref={null}
        />
      ) : (
        <div className="space-y-5">
          {/* Revenue */}
          <Card className="p-5">
            <CardHeader title="Revenue released" />
            {summary ? (
              <>
                <p className="mt-3 font-mono text-3xl font-semibold tabular-nums text-positive">
                  {formatNaira(BigInt(summary.revenueKobo))}
                </p>
                <p className="mt-1 text-xs text-ink-2">
                  Released to you across {summary.orders} order{summary.orders === 1 ? "" : "s"}.
                  The chain is the source of truth.
                </p>
              </>
            ) : (
              <p className="mt-3 text-sm text-ink-2">
                {live ? "Loading…" : "Earnings unavailable — the indexer is offline."}
              </p>
            )}
            <div className="mt-4">
              <Link href="/wallet">
                <Button variant="brand" size="sm">
                  <ArrowDown size={15} /> Withdraw on-chain
                </Button>
              </Link>
            </div>
          </Card>

          {/* Transactions */}
          <Card className="p-5">
            <CardHeader
              title="Transactions"
              action={
                indexer.live ? (
                  <span className="inline-flex items-center gap-1 text-xs text-positive">
                    <span className="h-1.5 w-1.5 rounded-full bg-positive" /> Live
                  </span>
                ) : (
                  <span className="text-xs text-ink-2">Indexer offline</span>
                )
              }
            />
            <div className="mt-3">
              {earnings.length === 0 ? (
                <p className="flex items-center gap-1.5 text-sm text-ink-2">
                  <Clock size={15} /> No escrow transactions yet.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {earnings.slice(0, 30).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm">{a.label}</p>
                        <p className="font-mono text-xs text-ink-2">
                          block {a.block} · {truncateHash(a.tx)}
                        </p>
                      </div>
                      {a.amountKobo != null && (
                        <span className="shrink-0 font-mono text-sm tabular-nums">
                          {formatNaira(BigInt(a.amountKobo))}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>

          <p className="flex items-start gap-1.5 text-xs text-ink-2">
            <Warning size={14} className="mt-0.5 shrink-0" />
            Withdrawal is an on-chain transaction from your wallet page. Nothing is marked
            &ldquo;withdrawn&rdquo; until the chain confirms it.
          </p>
        </div>
      )}
    </main>
  );
}