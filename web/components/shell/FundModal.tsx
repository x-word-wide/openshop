"use client";

import Link from "next/link";
import { toast } from "sonner";
import { Bank, Copy, Lock, ArrowDown, Coin, CheckCircle } from "@phosphor-icons/react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useWalletBalance } from "@/lib/useWallet";
import { formatNaira, truncateAddress } from "@/lib/money-format";

/// Fund modal: shows where money currently sits (from chain/indexer data) and the
/// honest routes to add or move funds. Never claims a balance or "paid" state before
/// the chain confirms it.
export function FundModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { openConnectModal } = useConnectModal();
  const { address, isConnected } = useAccount();
  const { balance } = useWalletBalance();

  const available = balance ? BigInt(balance.available) : 0n;
  const locked = balance ? BigInt(balance.lockedKobo) : 0n;
  const foodOnly = balance ? BigInt(balance.foodOnly) : 0n;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Fund your wallet"
      eyebrow="NGN balance"
      icon={<Coin size={20} />}
      size="md"
    >
      {!isConnected ? (
        <div className="space-y-3">
          <p className="text-sm leading-relaxed text-ink-2">
            Connect a wallet to view your NGN balance and fund escrow. Your login is a key
            to your account — no seed phrase, no custody by BuyChat.
          </p>
          <Button
            className="w-full"
            onClick={() => {
              onClose();
              openConnectModal?.();
            }}
          >
            Connect wallet
          </Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-surface-2/50 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-2">Connected wallet</span>
              <span className="font-mono text-xs text-ink">{truncateAddress(address ?? "", 5)}</span>
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-line bg-surface px-2 py-2">
                <dt className="text-[10px] uppercase tracking-wide text-ink-2">Available</dt>
                <dd className="mt-0.5 truncate font-mono text-xs font-semibold tabular-nums text-ink">
                  {formatNaira(available)}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-surface px-2 py-2">
                <dt className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wide text-ink-2">
                  <Lock size={10} /> Escrow
                </dt>
                <dd className="mt-0.5 truncate font-mono text-xs font-semibold tabular-nums text-ink">
                  {formatNaira(locked)}
                </dd>
              </div>
              <div className="rounded-xl border border-line bg-surface px-2 py-2">
                <dt className="text-[10px] uppercase tracking-wide text-ink-2">Food-only</dt>
                <dd className="mt-0.5 truncate font-mono text-xs font-semibold tabular-nums text-ink">
                  {formatNaira(foodOnly)}
                </dd>
              </div>
            </dl>
            {!balance && (
              <p className="mt-2 text-xs text-ink-2">
                No indexed balance yet — balances appear after funding is credited on-chain.
                If the indexer is offline, check the wallet page for the on-chain read.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-ink-2">Ways to add or move funds</p>
            <Route
              icon={<Bank size={17} />}
              title="Bank transfer via Anchor"
              sub="Credited to your NGN balance only after the funding attestation lands on-chain."
            />
            <Route
              icon={<ArrowDown size={17} />}
              title="Withdraw to bank"
              sub="Moves all cash-equivalent balance (never food-only credit) via FoodBarnVault.refund."
              href="/wallet"
              cta="Open wallet"
              onNavigate={onClose}
            />
            <Route
              icon={<CheckCircle size={17} />}
              title="Earn from sales"
              sub="Released escrow payouts land in your seller balance."
              href="/vendor/earnings"
              cta="Vendor earnings"
              onNavigate={onClose}
            />
          </div>

          <Button
            variant="secondary"
            className="w-full"
            onClick={async () => {
              if (!address) return;
              try {
                await navigator.clipboard.writeText(address);
                toast.success("Wallet address copied");
              } catch {
                toast.error("Could not copy address");
              }
            }}
          >
            <Copy size={16} /> Copy wallet address
          </Button>
          <p className="text-center text-[11px] leading-relaxed text-ink-2">
            OpenShop is unaudited and not deployed to mainnet. Never send funds you cannot
            afford to lose.
          </p>
        </div>
      )}
    </Modal>
  );
}

function Route({
  icon,
  title,
  sub,
  href,
  cta,
  onNavigate,
}: {
  icon: React.ReactNode;
  title: string;
  sub: string;
  href?: string;
  cta?: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-line bg-surface px-3 py-2.5">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{sub}</p>
        {href && cta && (
          <Link
            href={href}
            onClick={onNavigate}
            className="mt-1.5 inline-flex text-xs font-semibold text-accent hover:underline"
          >
            {cta} →
          </Link>
        )}
      </div>
    </div>
  );
}
