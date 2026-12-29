"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, BellSlash, Gear, ArrowRight } from "@phosphor-icons/react";
import { useAccount } from "wagmi";
import { useUnreadCount } from "@/lib/useNotifications";

/// Notification bell with unread badge and a dropdown. Works with or without a
/// connected wallet (guests are pointed to sign-in, connected users to their feed).
/// Closes on outside click, Escape and link navigation.
export function NotificationBell() {
  const { address } = useAccount();
  const { count } = useUnreadCount(address);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={count > 0 ? `Notifications, ${count} unread` : "Notifications"}
        aria-expanded={open}
        aria-haspopup="menu"
        className="relative grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface/80 text-ink-2 shadow-[var(--shadow-card)] transition-all duration-200 hover:border-accent/25 hover:text-ink active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
      >
        {count > 0 ? (
          <Bell size={18} weight="fill" className="text-accent" />
        ) : (
          <BellSlash size={18} />
        )}
        {count > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-ink shadow-[var(--glow-accent)]">
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-2xl border border-line bg-surface/95 shadow-[var(--shadow-float)] backdrop-blur-xl"
        >
          <div className="flex items-center justify-between border-b border-line px-3.5 py-3">
            <h3 className="text-sm font-semibold tracking-tight text-ink">Notifications</h3>
            {count > 0 && (
              <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold text-accent">
                {count} unread
              </span>
            )}
          </div>
          <div className="p-3.5">
            {!address ? (
              <p className="text-sm leading-relaxed text-ink-2">
                Connect a wallet to see deal updates, releases and dispute notices.
              </p>
            ) : count === 0 ? (
              <p className="text-sm leading-relaxed text-ink-2">
                You&rsquo;re all caught up — no unread notifications.
              </p>
            ) : (
              <p className="text-sm leading-relaxed text-ink-2">
                You have {count} unread notification{count === 1 ? "" : "s"}.
              </p>
            )}
            <div className="mt-3 flex flex-col gap-1">
              <Link
                href="/notifications"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center justify-between rounded-xl bg-accent/10 px-3 py-2 text-sm font-semibold text-accent transition-colors hover:bg-accent/15"
              >
                View all notifications <ArrowRight size={14} />
              </Link>
              <Link
                href="/notifications/preferences"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
              >
                <Gear size={14} /> Preferences
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
