"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import { Wallet, ArrowDown, Warning, Clock } from "@phosphor-icons/react";
import { useOnChainBalance, useWithdraw, useWalletBalance } from "@/lib/useWallet";
import { formatNaira } from "@/lib/money-format";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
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
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Wallet</h1>
        <p className="mt-1 text-sm text-ink-2">
          Your on-chain balance and withdrawal. The chain is the source of truth.
        </p>
      </div>

      {!isConnected ? (
        <Card className="p-6 text-center">
          <Wallet size={32} className="mx-auto text-ink-2" />
          <p className="mt-3 text-sm text-ink-2">Connect a wallet to view your balance.</p>
        </Card>
      ) : (
        <div className="space-y-5">
          {/* Balance — on-chain, the source of truth */}
          <Card className="p-5">
            <CardHeader title="Balance" />
            {balanceError ? (
              <p className="mt-3 flex items-center gap-1.5 text-sm text-negative">
                <Warning size={15} /> {balanceError}
              </p>
            ) : balance ? (
              <>
                <div className="mt-3">
                  <p className="text-xs text-ink-2">Available to withdraw</p>
                  <p className="mt-1 font-mono text-3xl font-semibold tabular-nums">
                    {formatNaira(withdrawableKobo)}
                  </p>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-4 border-t border-line pt-4">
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
                <div className="mt-4">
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
                </div>
              </>
            ) : (
              <p className="mt-3 text-sm text-ink-2">Reading the chain…</p>
            )}
          </Card>

          {/* Transactions — from the indexer, degrades gracefully */}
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
              {indexer.activity.length === 0 ? (
                <p className="flex items-center gap-1.5 text-sm text-ink-2">
                  <Clock size={15} /> No transactions yet.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {indexer.activity.slice(0, 20).map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm">{a.label}</p>
                        <p className="font-mono text-xs text-ink-2">
                          block {a.block} · {a.tx.slice(0, 10)}…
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
