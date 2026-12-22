"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { Bell, BellSlash, CheckCircle, WarningCircle, Info } from "@phosphor-icons/react";
import { useNotifications, markAllRead, type Notification } from "@/lib/useNotifications";

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  deals: <Info size={20} className="text-info" />,
  money: <CheckCircle size={20} className="text-positive" />,
  agent: <WarningCircle size={20} className="text-warning" />,
  identity: <Info size={20} className="text-info" />,
  system: <Info size={20} className="text-ink-2" />,
};

function formatTime(timestamp: number): string {
  const now = Date.now();
  const diff = now - timestamp;
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

export default function NotificationsPage() {
  const { address } = useAccount();
  const { notifications, loading, error } = useNotifications(address);
  const [markingRead, setMarkingRead] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;

  async function handleMarkAllRead() {
    if (!address) return;
    setMarkingRead(true);
    await markAllRead(address);
    setMarkingRead(false);
    // TODO: refresh notifications
  }

  if (!address) {
    return (
      <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <BellSlash size={48} className="mx-auto mb-4 text-ink-2" />
          <h1 className="mb-2 text-xl font-semibold">Notifications</h1>
          <p className="text-ink-2">Connect your wallet to view notifications.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          {unreadCount > 0 && (
            <p className="mt-1 text-sm text-ink-2">
              You have {unreadCount} unread notification{unreadCount === 1 ? "" : "s"}
            </p>
          )}
        </div>
        {unreadCount > 0 && (
          <button
            onClick={handleMarkAllRead}
            disabled={markingRead}
            className="rounded-lg border border-line bg-surface px-4 py-2 text-sm font-medium hover:bg-surface-2 disabled:opacity-50"
          >
            {markingRead ? "Marking..." : "Mark all read"}
          </button>
        )}
      </div>

      {loading && (
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <p className="text-ink-2">Loading notifications...</p>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <p className="text-negative">Error: {error}</p>
        </div>
      )}

      {!loading && !error && notifications.length === 0 && (
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <BellSlash size={48} className="mx-auto mb-4 text-ink-2" />
          <p className="text-ink-2">No notifications yet.</p>
        </div>
      )}

      {!loading && !error && notifications.length > 0 && (
        <div className="space-y-2">
          {notifications.map((notification) => (
            <div
              key={notification.id}
              className={`rounded-lg border p-4 ${
                notification.read
                  ? "border-line bg-surface"
                  : "border-accent/30 bg-accent/5"
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5">{CATEGORY_ICONS[notification.category] ?? CATEGORY_ICONS.system}</div>
                <div className="flex-1">
                  <h3 className="font-medium">{notification.title}</h3>
                  <p className="mt-1 text-sm text-ink-2">{notification.body}</p>
                  <p className="mt-2 text-xs text-ink-3">{formatTime(notification.createdAt)}</p>
                </div>
                {!notification.read && (
                  <div className="h-2 w-2 rounded-full bg-accent" />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 text-center">
        <a href="/notifications/preferences" className="text-sm text-accent hover:underline">
          Notification preferences
        </a>
      </div>
    </main>
  );
}
