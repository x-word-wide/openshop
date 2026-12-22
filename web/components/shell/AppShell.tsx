"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, Gear, Robot, BoundingBox, Storefront } from "@phosphor-icons/react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import ThemeToggle from "@/components/ThemeToggle";
import SignInModal from "@/components/SignInModal";
import { NotificationBell } from "@/components/NotificationBell";
import { Button } from "@/components/ui/Button";
import { truncateAddress, formatNaira, koboToNaira, truncateHash } from "@/lib/money-format";
import {
  useWalletBalance,
  useAgentActivity,
  type ActivityItem,
} from "@/lib/useWallet";

export type TabId = "shop" | "stake" | "foodbarn" | "admin";

const TABS: { id: TabId; label: string }[] = [
  { id: "shop", label: "Shop" },
  { id: "stake", label: "Stake" },
  { id: "foodbarn", label: "Food Barn" },
  { id: "admin", label: "Admin" },
];

/// App shell (UI §3): single-line top nav (three tabs), sticky wallet bar, and a 320px
/// agent rail on wide screens. The wallet bar shows the live NGN balance and the rail shows
/// on-chain activity — both fed by the indexer read API (services/indexer) via `useWallet`.
export default function AppShell({
  active,
  onTab,
  children,
}: {
  active: TabId;
  onTab: (t: TabId) => void;
  children: React.ReactNode;
}) {
  const { address, isConnected } = useAccount();
  const [signInOpen, setSignInOpen] = useState(false);
  const { balance } = useWalletBalance();
  const { activity } = useAgentActivity();

  return (
    <div className="min-h-[100dvh] pb-16 md:pb-0">
      <header className="sticky top-0 z-20 border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-5 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent text-accent-ink">
              <BoundingBox size={18} weight="bold" />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">BuyChat</span>
          </div>

          <nav className="flex items-center gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => onTab(t.id)}
                className={`rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active === t.id
                    ? "bg-surface-2 text-ink"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs text-ink-2 md:inline-flex">
              <Robot size={15} />
              Agent live
            </span>
            <ThemeToggle />
            <NotificationBell />
            <IconButton label="Settings">
              <Gear size={18} />
            </IconButton>
            {isConnected ? (
              <ConnectButton />
            ) : (
              <Button size="sm" onClick={() => setSignInOpen(true)}>
                Sign in
              </Button>
            )}
          </div>
        </div>
      </header>

      <div className="border-b border-line bg-surface">
        <div className="mx-auto flex h-12 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <span className="text-sm font-medium">Wallet</span>
          {isConnected && address ? (
            <Link
              href="/wallet"
              className="font-mono text-sm tabular-nums text-ink-2 hover:text-ink hover:underline"
              title="View wallet"
            >
              {truncateAddress(address, 4)}
            </Link>
          ) : (
            <span className="text-sm text-ink-2">
              Connect a wallet to see your balance
            </span>
          )}
          {isConnected && balance ? (
            <Link
              href="/wallet"
              className="flex items-baseline gap-2 text-sm text-ink-2 hover:underline"
              title="View wallet"
            >
              <span className="font-mono tabular-nums text-ink">
                {formatNaira(balance.available)}
              </span>
              {BigInt(balance.lockedKobo) > 0n && (
                <span>
                  <span className="font-mono tabular-nums">
                    {koboToNaira(balance.lockedKobo)}
                  </span>{" "}
                  locked
                </span>
              )}
              {BigInt(balance.foodOnly) > 0n && (
                <span>
                  <span className="font-mono tabular-nums">
                    {koboToNaira(balance.foodOnly)}
                  </span>{" "}
                  food-only
                </span>
              )}
            </Link>
          ) : (
            <span className="text-sm text-ink-2">
              · NGN balance appears after Anchor funding
            </span>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/vendor"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:text-ink"
              title="Vendor dashboard"
            >
              <Storefront size={14} /> Vendor
            </Link>
            <button className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-ink">
              + Fund
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto flex max-w-[1440px] gap-6 px-4 py-6 sm:px-6">
        <main className="min-w-0 flex-1">{children}</main>
        <aside className="hidden w-80 shrink-0 xl:block">
          <AgentRail activity={activity} />
        </aside>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface md:hidden">
        <div className="flex">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => onTab(t.id)}
              className={`flex-1 py-3 text-xs font-medium transition-colors ${
                active === t.id ? "text-accent" : "text-ink-2"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      <SignInModal open={signInOpen} onClose={() => setSignInOpen(false)} />
    </div>
  );
}

function IconButton({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      aria-label={label}
      className="grid h-9 w-9 place-items-center rounded-lg border border-line text-ink-2 transition-colors hover:text-ink"
    >
      {children}
    </button>
  );
}

function AgentRail({ activity }: { activity: ActivityItem[] }) {
  return (
    <div className="sticky top-24 rounded-xl border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Robot size={18} />
        <span className="text-sm font-medium">Picks agent</span>
        <span className="ml-auto flex items-center gap-1.5 text-xs text-positive">
          <span className="h-1.5 w-1.5 rounded-full bg-positive" />
          live
        </span>
      </div>
      <div className="px-4 py-3 text-sm">
        <p className="text-ink-2">Policy: 5,000 NGN/day</p>
        <div className="mt-3 flex gap-2">
          <button className="flex-1 rounded-lg border border-line px-3 py-1.5 text-xs font-medium text-ink">
            Review
          </button>
          <button className="flex-1 rounded-lg border border-negative px-3 py-1.5 text-xs font-medium text-negative">
            Pause all
          </button>
        </div>
      </div>
      <div className="border-t border-line px-4 py-3">
        <p className="text-xs uppercase tracking-wide text-ink-2">Activity</p>
        {activity.length === 0 ? (
          <p className="mt-2 text-sm text-ink-2">
            No agent activity yet. Deals and blind picks will appear here.
          </p>
        ) : (
          <ul className="mt-2 space-y-2.5">
            {activity.map((a) => (
              <li key={a.id} className="text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-ink">{a.label}</span>
                  {a.amountKobo != null && (
                    <span className="font-mono text-xs tabular-nums text-ink-2">
                      {formatNaira(a.amountKobo)}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-ink-2">
                  blk {Number(a.block).toLocaleString("en-NG")} · {truncateHash(a.tx)}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
