"use client";

import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  Bell,
  Gear,
  Robot,
  BoundingBox,
  Storefront,
  ChartLineUp,
  CookingPot,
  ShieldCheck,
  Wallet,
  Plus,
  ArrowUpRight,
  Pause,
  Play,
  Clock,
  CheckCircle,
} from "@phosphor-icons/react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import ThemeToggle from "@/components/ThemeToggle";
import SignInModal from "@/components/SignInModal";
import { NotificationBell } from "@/components/NotificationBell";
import { SettingsModal } from "@/components/shell/SettingsModal";
import { FundModal } from "@/components/shell/FundModal";
import { Button, IconButton } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { truncateAddress, formatNaira, koboToNaira, truncateHash, safeKobo } from "@/lib/money-format";
import { useWalletBalance, useAgentActivity, type ActivityItem } from "@/lib/useWallet";
import { useAgentPolicy } from "@/lib/useAgentPolicy";
import { fetchRestoredByWallet, type RestoredProfile } from "@/lib/restore";

const SignInContext = createContext<{ openSignIn: () => void }>({ openSignIn: () => {} });

export function useSignIn() {
  return useContext(SignInContext);
}

export type TabId = "shop" | "stake" | "foodbarn";

const TABS: { id: TabId; label: string; icon: typeof Storefront }[] = [
  { id: "shop", label: "Shop", icon: Storefront },
  { id: "stake", label: "Stake", icon: ChartLineUp },
  { id: "foodbarn", label: "Food Barn", icon: CookingPot },
];

/// App shell (UI §3): glass sticky header with animated surface tabs, wallet status strip,
/// agent rail (wide screens) and a mobile bottom nav. Every control is wired - settings,
/// funding, notifications, agent review and pause all open real dialogs or route.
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
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fundOpen, setFundOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const { balance } = useWalletBalance();
  const { activity } = useAgentActivity();
  const { policy, update } = useAgentPolicy();
  const reduce = useReducedMotion();
  const [restored, setRestored] = useState<RestoredProfile | null>(null);

  // If this wallet has a restored BuyChat profile bound to it, surface it in
  // the wallet strip so returning users see their identity immediately.
  useEffect(() => {
    let cancelled = false;
    if (!address) {
      setRestored(null);
      return;
    }
    fetchRestoredByWallet(address).then((p) => {
      if (!cancelled) setRestored(p);
    });
    return () => {
      cancelled = true;
    };
  }, [address]);

  const paused = policy.paused;

  return (
    <SignInContext.Provider value={{ openSignIn: () => setSignInOpen(true) }}>
    <div className="min-h-[100dvh] pb-24 md:pb-0">
      <header className="glass-bar sticky top-0 z-30 border-b border-line">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-4 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => onTab("shop")}
            className="flex items-center gap-2.5 rounded-xl py-1 pr-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            aria-label="BuyChat home"
          >
            <span className="grid h-9 w-9 place-items-center rounded-[11px] bg-gradient-to-br from-accent to-gold text-accent-ink shadow-[var(--glow-accent)]">
              <BoundingBox size={20} weight="bold" />
            </span>
            <span className="leading-tight">
              <span className="block text-[15px] font-semibold tracking-[-0.02em] text-ink">BuyChat</span>
              <span className="hidden text-[10px] font-medium uppercase tracking-[0.14em] text-ink-2 sm:block">
                OpenShop
              </span>
            </span>
          </button>

          <nav
            aria-label="Surfaces"
            className="hidden items-center gap-0.5 rounded-2xl border border-line bg-surface/60 p-1 shadow-[var(--shadow-card)] md:flex"
          >
            {TABS.map((t) => {
              const Icon = t.icon;
              const isActive = active === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTab(t.id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`relative inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-semibold tracking-[-0.01em] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                    isActive ? "text-ink" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="shell-tab-pill"
                      className="absolute inset-0 rounded-xl border border-line bg-surface shadow-[0_2px_10px_-2px_rgb(34_30_26_/_0.14)]"
                      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 34 }}
                    />
                  )}
                  <Icon size={16} weight={isActive ? "fill" : "regular"} className="relative z-10" />
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              aria-label={paused ? "Picks agent is paused. Review agent activity" : "Picks agent is live. Review agent activity"}
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-semibold transition hover:brightness-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 sm:inline-flex ${
                paused
                  ? "border-warning/30 bg-warning/10 text-warning"
                  : "border-positive/30 bg-positive/10 text-positive"
              }`}
              title={paused ? "Picks agent is paused. Tap to review" : "Picks agent is live. Tap to review"}
            >
              <Robot size={14} weight="duotone" />
              {paused ? "Agent paused" : "Agent live"}
            </button>
            <ThemeToggle />
            <NotificationBell />
            <IconButton label="Settings" onClick={() => setSettingsOpen(true)}>
              <Gear size={18} />
            </IconButton>
            <div className="hidden sm:block">{isConnected ? <ConnectButton /> : null}</div>
            {isConnected ? (
              <div className="sm:hidden">
                <ConnectButton showBalance={false} accountStatus="avatar" chainStatus="none" />
              </div>
            ) : (
              <Button size="sm" onClick={() => setSignInOpen(true)}>
                Sign in
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Wallet status strip */}
      <div className="relative z-10 border-b border-line bg-surface/55 backdrop-blur-md">
        <div className="mx-auto flex h-auto min-h-12 max-w-[1440px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 sm:px-6">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
            <Wallet size={15} /> Wallet
          </span>
          {isConnected && address ? (
            <>
              <Link
                href="/wallet"
                className="font-mono text-xs tabular-nums text-ink-2 transition-colors hover:text-ink hover:underline"
                title="View wallet"
              >
                {truncateAddress(address, 4)}
              </Link>
              {balance ? (
                <Link
                  href="/wallet"
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-ink-2 hover:underline"
                  title="View wallet"
                >
                  <span className="font-mono text-[13px] font-semibold tabular-nums text-ink">
                    {formatNaira(balance.available)}
                  </span>
                  {safeKobo(balance.lockedKobo) > 0n && (
                    <span>
                      <span className="font-mono tabular-nums text-ink">
                        {koboToNaira(balance.lockedKobo)}
                      </span>{" "}
                      NGN locked
                    </span>
                  )}
                  {safeKobo(balance.foodOnly) > 0n && (
                    <span className="rounded-full border border-gold/30 bg-gold/10 px-1.5 py-0.5 text-[10px] font-medium text-ink">
                      {koboToNaira(balance.foodOnly)} NGN food-only
                    </span>
                  )}
                </Link>
              ) : (
                <span className="text-xs text-ink-2">Balance appears after funding is credited</span>
              )}
              {restored && (
                <Link
                  href="/wallet"
                  title="Your restored BuyChat profile, linked to this wallet"
                  className="inline-flex items-center gap-1.5 rounded-full border border-positive/30 bg-positive/10 px-2.5 py-1 text-[11px] font-semibold text-ink transition-colors hover:border-positive/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <CheckCircle size={13} weight="fill" className="shrink-0 text-positive" />
                  {restored.photoUrl?.startsWith("http") && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={restored.photoUrl} alt="" className="h-4 w-4 rounded-full object-cover" />
                  )}
                  <span className="max-w-36 truncate">
                    {restored.displayName ?? restored.username ?? "Restored profile"}
                  </span>
                  <span className="hidden font-medium text-ink-2 sm:inline">· BuyChat restored</span>
                </Link>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setSignInOpen(true)}
              className="text-xs text-ink-2 underline decoration-line underline-offset-2 transition-colors hover:text-ink"
            >
              Sign in to see your balance
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/vendor"
              className="inline-flex items-center gap-1.5 rounded-[10px] border border-line bg-surface/70 px-2.5 py-1.5 text-xs font-medium text-ink-2 transition-colors hover:border-accent/25 hover:text-ink"
              title="Vendor dashboard"
            >
              <Storefront size={14} /> Vendor
            </Link>
            <button
              type="button"
              onClick={() => setFundOpen(true)}
              className="inline-flex items-center gap-1 rounded-[10px] bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink shadow-[var(--glow-accent)] transition-all hover:brightness-105 active:scale-95"
            >
              <Plus size={13} weight="bold" /> Fund
            </button>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-auto flex max-w-[1440px] gap-6 px-4 py-6 sm:px-6 lg:py-8">
        <main className="min-w-0 flex-1">{children}</main>
        <aside className="hidden w-80 shrink-0 xl:block">
          <AgentRail
            activity={activity}
            paused={paused}
            limitKobo={policy.dailyLimitKobo}
            onReview={() => setReviewOpen(true)}
            onTogglePause={() => {
              update({ paused: !paused });
              toast(paused ? "Picks agent resumed" : "Picks agent paused", {
                description: paused
                  ? "The agent may propose new deals again."
                  : "No new deals will be proposed until you resume.",
              });
            }}
          />
        </aside>
      </div>

      {/* Mobile bottom nav: all four surfaces + wallet shortcut */}
      <nav
        aria-label="Primary"
        className="glass-bar fixed inset-x-0 bottom-0 z-30 border-t border-line pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="mx-auto flex max-w-lg items-stretch">
          {TABS.map((t) => {
            const Icon = t.icon;
            const isActive = active === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTab(t.id)}
                aria-current={isActive ? "page" : undefined}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold transition-colors ${
                  isActive ? "text-accent" : "text-ink-2"
                }`}
              >
                <Icon size={20} weight={isActive ? "fill" : "regular"} />
                {t.label}
              </button>
            );
          })}
          <Link
            href="/wallet"
            className="flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[10px] font-semibold text-ink-2 transition-colors hover:text-accent"
          >
            <Wallet size={20} />
            Wallet
          </Link>
        </div>
      </nav>

      <SignInModal open={signInOpen} onClose={() => setSignInOpen(false)} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <FundModal open={fundOpen} onClose={() => setFundOpen(false)} />
      <ReviewModal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        activity={activity}
        paused={paused}
        limitKobo={policy.dailyLimitKobo}
        onTogglePause={() => {
          update({ paused: !paused });
          toast(paused ? "Picks agent resumed" : "Picks agent paused");
        }}
      />
    </div>
    </SignInContext.Provider>
  );
}

function AgentRail({
  activity,
  paused,
  limitKobo,
  onReview,
  onTogglePause,
}: {
  activity: ActivityItem[];
  paused: boolean;
  limitKobo: string;
  onReview: () => void;
  onTogglePause: () => void;
}) {
  return (
    <div className="sticky top-24 overflow-hidden rounded-2xl border border-line bg-surface/80 shadow-[var(--shadow-card)] backdrop-blur-xl">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-accent/10 text-accent">
          <Robot size={18} weight="duotone" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold tracking-tight text-ink">Picks agent</p>
          <p className={`text-[11px] font-medium ${paused ? "text-warning" : "text-positive"}`}>
            {paused ? "Paused" : "Live"}
          </p>
        </div>
        <span className="ml-auto flex items-center gap-1.5 text-[11px] text-ink-2">
          {paused ? <Pause size={12} /> : <span className="live-dot text-positive" />}
          {paused ? "no picks" : "watching"}
        </span>
      </div>
      <div className="px-4 py-3 text-sm">
        <div className="flex items-center justify-between rounded-xl border border-line bg-surface-2/45 px-3 py-2 text-xs">
          <span className="text-ink-2">Daily limit</span>
          <span className="font-mono font-semibold tabular-nums text-ink">
            {formatNaira(limitKobo)}/day
          </span>
        </div>
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="secondary" className="flex-1" onClick={onReview}>
            Review
          </Button>
          <Button
            size="sm"
            variant={paused ? "positive" : "danger"}
            className="flex-1"
            onClick={onTogglePause}
          >
            {paused ? <Play size={13} weight="fill" /> : <Pause size={13} weight="fill" />}
            {paused ? "Resume" : "Pause all"}
          </Button>
        </div>
      </div>
      <div className="border-t border-line px-4 py-3">
        <p className="eyebrow">Activity</p>
        {activity.length === 0 ? (
          <p className="mt-2 text-xs leading-relaxed text-ink-2">
            No agent activity yet. Deals and blind picks will appear here once the indexer
            sees them.
          </p>
        ) : (
          <ul className="mt-2.5 max-h-[340px] space-y-3 overflow-y-auto pr-1">
            {activity.slice(0, 8).map((a) => (
              <li key={a.id} className="text-sm">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13px] text-ink">{a.label}</span>
                  {a.amountKobo != null && (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-ink-2">
                      {formatNaira(a.amountKobo)}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-ink-2">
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

function ReviewModal({
  open,
  onClose,
  activity,
  paused,
  limitKobo,
  onTogglePause,
}: {
  open: boolean;
  onClose: () => void;
  activity: ActivityItem[];
  paused: boolean;
  limitKobo: string;
  onTogglePause: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Review agent activity"
      eyebrow="Picks agent"
      icon={<Robot size={20} />}
      size="lg"
      footer={
        <>
          <Button
            size="sm"
            variant={paused ? "positive" : "danger"}
            onClick={onTogglePause}
          >
            {paused ? "Resume agent" : "Pause all agent actions"}
          </Button>
          <Button size="sm" variant="secondary" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-semibold ${
              paused
                ? "border-warning/30 bg-warning/10 text-warning"
                : "border-positive/30 bg-positive/10 text-positive"
            }`}
          >
            {paused ? <Pause size={12} /> : <Clock size={12} />}
            {paused ? "Paused" : "Live"}
          </span>
          <span className="rounded-full border border-line bg-surface-2/60 px-2.5 py-1 font-mono text-ink-2">
            limit {formatNaira(limitKobo)}/day
          </span>
        </div>
        <p className="text-sm leading-relaxed text-ink-2">
          The picks agent proposes deals within your daily limit. It never funds or pays for anything on its own. You review each deal and sign for every money move.
        </p>
        {activity.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line bg-surface-2/40 px-4 py-8 text-center">
            <Clock size={24} className="mx-auto text-ink-2" />
            <p className="mt-2 text-sm font-medium text-ink">No activity recorded yet</p>
            <p className="mt-1 text-xs text-ink-2">
              On-chain events attributed to your account will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {activity.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 px-3.5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink">{a.label}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-ink-2">
                    {a.surface} · {a.event} · blk {Number(a.block).toLocaleString("en-NG")} ·{" "}
                    {truncateHash(a.tx, 6)}
                  </p>
                </div>
                {a.amountKobo != null && (
                  <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-ink">
                    {formatNaira(a.amountKobo)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
