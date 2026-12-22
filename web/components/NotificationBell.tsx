"use client";

import { useState } from "react";
import { Bell, BellSlash } from "@phosphor-icons/react";
import { useAccount } from "wagmi";
import { useUnreadCount } from "@/lib/useNotifications";

/// Notification bell icon with unread count badge.
/// Shows in the AppShell header. Clicking navigates to /notifications.
export function NotificationBell() {
  const { address } = useAccount();
  const { count } = useUnreadCount(address);
  const [open, setOpen] = useState(false);

  if (!address) return null;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="relative rounded-lg p-2 text-ink-2 hover:bg-surface-2 hover:text-ink transition-colors"
        aria-label="Notifications"
      >
        {count > 0 ? (
          <Bell size={20} weight="fill" className="text-accent" />
        ) : (
          <BellSlash size={20} />
        )}
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-accent-ink">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-lg border border-line bg-surface shadow-lg">
          <div className="border-b border-line p-3">
            <h3 className="text-sm font-semibold">Notifications</h3>
          </div>
          <div className="p-3">
            <p className="text-sm text-ink-2">
              {count === 0
                ? "No unread notifications"
                : `You have ${count} unread notification${count === 1 ? "" : "s"}`}
            </p>
            <a
              href="/notifications"
              className="mt-2 block text-sm text-accent hover:underline"
              onClick={() => setOpen(false)}
            >
              View all notifications
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
