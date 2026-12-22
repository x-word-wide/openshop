"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";

/// Client hooks for the OpenShop notification service. These poll the notification
/// HTTP API and degrade gracefully when it isn't running — the UI falls back to
/// placeholders, so the app still builds and renders without the service up.

export type Notification = {
  id: string;
  type: string;
  category: string;
  title: string;
  body: string;
  recipients: string[];
  args: Record<string, unknown>;
  createdAt: number;
  read: boolean;
};

export type Prefs = {
  deals: boolean;
  money: boolean;
  agent: boolean;
  identity: boolean;
  system: boolean;
};

const NOTIFY_URL = process.env.NEXT_PUBLIC_NOTIFY_URL ?? "";

/// Fetch notifications for an address.
export function useNotifications(address: string | undefined) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address || !NOTIFY_URL) {
      setNotifications([]);
      return;
    }

    setLoading(true);
    setError(null);

    fetch(`${NOTIFY_URL}/api/v1/notifications/${address}?limit=50`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        setNotifications(data.notifications ?? []);
      })
      .catch((err) => {
        setError(err.message);
        setNotifications([]);
      })
      .finally(() => setLoading(false));
  }, [address]);

  return { notifications, loading, error };
}

/// Fetch unread count for an address.
export function useUnreadCount(address: string | undefined) {
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!address || !NOTIFY_URL) {
      setCount(0);
      return;
    }

    setLoading(true);
    fetch(`${NOTIFY_URL}/api/v1/notifications/${address}/unread-count`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        setCount(data.count ?? 0);
      })
      .catch(() => {
        setCount(0);
      })
      .finally(() => setLoading(false));
  }, [address]);

  return { count, loading };
}

/// Mark all notifications as read for an address.
export async function markAllRead(address: string): Promise<void> {
  if (!NOTIFY_URL) return;
  await fetch(`${NOTIFY_URL}/api/v1/notifications/${address}/read-all`, {
    method: "POST",
  });
}

/// Fetch user preferences.
export function usePrefs(address: string | undefined) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!address || !NOTIFY_URL) {
      setPrefs(null);
      return;
    }

    setLoading(true);
    setError(null);

    fetch(`${NOTIFY_URL}/api/v1/prefs/${address}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        setPrefs(data.prefs ?? null);
      })
      .catch((err) => {
        setError(err.message);
        setPrefs(null);
      })
      .finally(() => setLoading(false));
  }, [address]);

  return { prefs, loading, error };
}

/// Update user preferences.
export async function updatePrefs(address: string, prefs: Prefs): Promise<void> {
  if (!NOTIFY_URL) return;
  await fetch(`${NOTIFY_URL}/api/v1/prefs/${address}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prefs }),
  });
}
