"use client";

import { useCallback, useEffect, useState } from "react";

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

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/// Fetch notifications for an address. Returns a `refresh` callback so actions
/// (mark-all-read, retry) can re-pull the list from the service.
export function useNotifications(address: string | undefined) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [configured] = useState(() => Boolean(NOTIFY_URL));

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!address || !NOTIFY_URL) {
      setNotifications([]);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchJson<{ notifications?: Notification[] }>(
      `${NOTIFY_URL}/api/v1/notifications/${address}?limit=50`,
    )
      .then((data) => {
        if (cancelled) return;
        setNotifications(data.notifications ?? []);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load notifications");
        setNotifications([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [address, nonce]);

  return { notifications, loading, error, refresh, configured };
}

/// Fetch unread count for an address.
export function useUnreadCount(address: string | undefined, key: number = 0) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!address || !NOTIFY_URL) {
      setCount(0);
      return;
    }
    let cancelled = false;
    fetchJson<{ count?: number }>(`${NOTIFY_URL}/api/v1/notifications/${address}/unread-count`)
      .then((data) => {
        if (!cancelled) setCount(data.count ?? 0);
      })
      .catch(() => {
        if (!cancelled) setCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [address, key]);

  return { count };
}

/// Mark all notifications as read for an address. Throws on a non-OK response so
/// callers can surface the failure instead of pretending it worked.
export async function markAllRead(address: string): Promise<void> {
  if (!NOTIFY_URL) return;
  const res = await fetch(`${NOTIFY_URL}/api/v1/notifications/${address}/read-all`, {
    method: "POST",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/// Fetch user preferences, with a `refresh` callback for retries.
export function usePrefs(address: string | undefined) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!address || !NOTIFY_URL) {
      setPrefs(null);
      setError(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchJson<{ prefs?: Prefs }>(`${NOTIFY_URL}/api/v1/prefs/${address}`)
      .then((data) => {
        if (cancelled) return;
        setPrefs(data.prefs ?? null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Could not load preferences");
        setPrefs(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [address, nonce]);

  return { prefs, loading, error, refresh };
}

/// Update user preferences. Throws on a non-OK response so the toggle can roll back.
export async function updatePrefs(address: string, prefs: Prefs): Promise<void> {
  if (!NOTIFY_URL) throw new Error("Notification service is not configured (NEXT_PUBLIC_NOTIFY_URL).");
  const res = await fetch(`${NOTIFY_URL}/api/v1/prefs/${address}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prefs }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}
