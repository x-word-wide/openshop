"use client";

import { useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import {
  Bell,
  BellSlash,
  CheckCircle,
  WarningCircle,
  Info,
  ArrowLeft,
  ArrowClockwise,
  Gear,
  Warning,
} from "@phosphor-icons/react";
import { useNotifications, markAllRead, type Notification } from "@/lib/useNotifications";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConnectPrompt } from "@/components/ui/ConnectPrompt";
import { errorText } from "@/lib/validate";

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  deals: <Info size={18} className="text-info" />,
  money: <CheckCircle size={18} className="text-positive" />,
  agent: <WarningCircle size={18} className="text-warning" />,
  identity: <Info size={18} className="text-info" />,
  system: <Info size={18} className="text-ink-2" />,
};

function formatTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString("en-NG");
}

export default function NotificationsPage() {
  const { address } = useAccount();
  const { notifications, loading, error, refresh, configured } = useNotifications(address);
  const [markingRead, setMarkingRead] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  async function handleMarkAllRead() {
    if (!address) {
      toast.error("Connect your wallet first.");
      return;
    }
    setMarkingRead(true);
    try {
      await markAllRead(address);
      toast.success("All notifications marked read");
      refresh();
    } catch (e) {
      toast.error("Could not mark notifications read", {
        description: errorText(e, "notification service unavailable"),
      });
    } finally {
      setMarkingRead(false);
    }
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <Link
        href="/"
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        <ArrowLeft size={14} /> Back to shop
      </Link>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Activity</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Notifications</h1>
          <p className="mt-1 text-sm text-ink-2">
            {address
              ? unreadCount > 0
                ? `${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}`
                : "You are all caught up."
              : "Connect your wallet to see notifications."}
          </p>
        </div>
        {address && (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => refresh()}
              disabled={loading}
              aria-label="Refresh notifications"
            >
              <ArrowClockwise size={14} className={loading ? "animate-spin" : undefined} />
              Refresh
            </Button>
            {unreadCount > 0 && (
              <Button
                variant="brand"
                size="sm"
                onClick={() => void handleMarkAllRead()}
                disabled={markingRead}
              >
                {markingRead ? "Marking…" : "Mark all read"}
              </Button>
            )}
          </div>
        )}
      </div>

      {!address ? (
        <ConnectPrompt
          icon={<BellSlash size={26} />}
          title="No wallet connected"
          description="Connect your wallet to view notifications for your address."
          backHref={null}
        />
      ) : !configured ? (
        <Card className="p-6 text-center">
          <Warning size={26} className="mx-auto text-warning" />
          <p className="mt-2 text-sm font-medium text-ink">Notification service not configured</p>
          <p className="mt-1 text-xs text-ink-2">
            Set NEXT_PUBLIC_NOTIFY_URL to load notifications for this address.
          </p>
        </Card>
      ) : loading && notifications.length === 0 ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-ink-2">Loading notifications…</p>
        </Card>
      ) : error ? (
        <Card className="p-6 text-center">
          <Warning size={26} className="mx-auto text-negative" />
          <p className="mt-2 text-sm font-medium text-ink">Could not load notifications</p>
          <p className="mt-1 text-xs text-ink-2">{error}</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => refresh()}>
            Try again
          </Button>
        </Card>
      ) : notifications.length === 0 ? (
        <Card className="p-8 text-center">
          <BellSlash size={28} className="mx-auto text-ink-2" />
          <p className="mt-2 text-sm font-medium text-ink">No notifications yet</p>
          <p className="mt-1 text-xs text-ink-2">
            Deal updates, releases and account activity will show up here.
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {notifications.map((notification: Notification) => (
            <li
              key={notification.id}
              className={`rounded-2xl border p-4 transition-colors ${
                notification.read
                  ? "border-line bg-surface"
                  : "border-accent/30 bg-accent/5"
              }`}
            >
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2/70">
                  {CATEGORY_ICONS[notification.category] ?? CATEGORY_ICONS.system}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-ink">{notification.title}</h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-2">{notification.body}</p>
                  <p className="mt-2 text-[11px] text-ink-3">{formatTime(notification.createdAt)}</p>
                </div>
                {!notification.read && (
                  <span
                    className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent"
                    aria-label="Unread"
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 flex justify-center">
        <Link
          href="/notifications/preferences"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
        >
          <Gear size={14} /> Notification preferences
        </Link>
      </div>
    </main>
  );
}
