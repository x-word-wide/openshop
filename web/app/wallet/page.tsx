"use client";

import { useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import {
  Wallet,
  ArrowDown,
  Warning,
  Clock,
  ArrowLeft,
  ArrowClockwise,
  CheckCircle,
} from "@phosphor-icons/react";
import { useOnChainBalance, useWithdraw, useWalletBalance } from "@/lib/useWallet";
import { formatNaira, truncateHash } from "@/lib/money-format";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { ConnectPrompt } from "@/components/ui/ConnectPrompt";
import { WithdrawModal } from "@/components/wallet/WithdrawModal";

/// Wallet page (BuyChat 3.0 plan P1 §5): balance, transactions, withdrawal.
///
/// The balance is read on-chain from FoodBarnVault — the source of truth. The
/// transaction history comes from the indexer and degrades gracefully when it isn't
/// running. Withdrawal is an on-chain transaction (FoodBarnVault.refund); nothing is
/// ever labelled "withdrawn" before the chain confirms it.
export default function WalletPage() {
  const { isConnected } = useAccount();
  const { balance, error: balanceError, reload } = useOnChainBalance();
  const indexer = useWalletBalance();
  const { state, withdraw, reset, withdrawableKobo } = useWithdraw();
  const [withdrawOpen, setWithdrawOpen] = useState(false);

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <Link
        href="/"
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        <ArrowLeft size={14} /> Back to shop
      </Link>

      <div className="mb-6">
        <p className="eyebrow">Balance</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Wallet</h1>
        <p className="mt-1 text-sm text-ink-2">
          Your on-chain balance and withdrawal. The chain is the source of truth.
        </p>
      </div>

      {!isConnected ? (
        <ConnectPrompt
          icon={<Wallet size={26} />}
          title="No wallet connected"
          description="Connect a wallet to view your on-chain balance and withdraw."
          backHref={null}
        />
      ) : (
        <div className="space-y-5">
          {/* Balance — on-chain, the source of truth */}
          <Card className="p-5">
            <CardHeader
              title="Balance"
              subtitle="FoodBarnVault buckets read live from the chain"
              action={
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void reload()}
                  aria-label="Refresh on-chain balance"
                >
                  <ArrowClockwise size={14} /> Refresh
                </Button>
              }
            />
            {balanceError ? (
              <p
                role="alert"
                className="mt-3 flex items-start gap-1.5 rounded-xl border border-negative/25 bg-negative/5 px-3 py-2 text-sm text-negative"
              >
                <Warning size={15} className="mt-0.5 shrink-0" /> {balanceError}
              </p>
            ) : balance ? (
              <>
                <div className="mt-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-ink-2">Available to withdraw</p>
                  <p className="mt-1 font-mono text-3xl font-semibold tabular-nums tracking-[-0.02em] text-ink">
                    {formatNaira(withdrawableKobo)}
                  </p>
                  <p className="mt-1 text-xs text-ink-2">
                    Available + food pool + pending fee. Food-only credit is never returned as cash.
                  </p>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
                  <div>
                    <dt className="text-xs text-ink-2">Available</dt>
                    <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(balance.available)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-2">Food pool</dt>
                    <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(balance.foodPool)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-2">Food-only</dt>
                    <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(balance.foodOnly)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-ink-2">Pending fee</dt>
                    <dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(balance.pendingFee)}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <Button
                    variant="brand"
                    onClick={() => {
                      reset();
                      setWithdrawOpen(true);
                    }}
                    disabled={withdrawableKobo === 0n}
                  >
                    <ArrowDown size={16} /> Withdraw
                  </Button>
                  {withdrawableKobo === 0n && (
                    <span className="text-xs text-ink-2">
                      Nothing to withdraw yet — food-only credit stays food-only.
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="mt-4 space-y-2">
                <div className="skeleton h-9 w-48 rounded-xl" />
                <p className="text-xs text-ink-2">Reading the chain…</p>
              </div>
            )}
          </Card>

          {/* Transactions — from the indexer, degrades gracefully */}
          <Card className="p-5">
            <CardHeader
              title="Transactions"
              action={
                indexer.live ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-positive">
                    <span className="h-1.5 w-1.5 rounded-full bg-positive" /> Live
                  </span>
                ) : (
                  <span className="text-xs text-ink-2">Indexer offline</span>
                )
              }
            />
            <div className="mt-3">
              {indexer.activity.length === 0 ? (
                <p className="flex items-center gap-1.5 text-sm text-ink-2">
                  <Clock size={15} /> No transactions yet.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {indexer.activity.slice(0, 20).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-ink">{a.label}</p>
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

          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-ink-2">
            <CheckCircle size={14} className="mt-0.5 shrink-0 text-positive" />
            OpenShop contracts are unaudited and not deployed on mainnet. Nothing is marked
            withdrawn until the chain confirms the transaction.
          </p>
        </div>
      )}

      <WithdrawModal
        open={withdrawOpen}
        onClose={() => {
          setWithdrawOpen(false);
          reset();
        }}
        state={state}
        withdrawableKobo={withdrawableKobo}
        onWithdraw={async () => {
          await withdraw();
          await reload();
        }}
      />
    </main>
  );
}
