// OpenShop notification store — JSON ledger for notifications + user preferences.
// Same pattern as the indexer store: replayable JSON for v1, Postgres in production.
//
// Storage shape:
//   { notifications: [...], prefs: { [address]: { [category]: boolean } } }
//
// Notifications are append-only (newest first). Preferences are per-address, per-category.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

/// JSON store (v1 default).
export function createJsonStore(path = join(__dirname, 'notifications.json')) {
  function load() {
    if (!existsSync(path)) return { notifications: [], prefs: {} };
    return JSON.parse(readFileSync(path, 'utf8'));
  }
  function save(data) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(data, null, 2));
  }
  return { load, save };
}

/// In-memory store (for tests).
export function createMemoryStore() {
  let data = { notifications: [], prefs: {} };
  return {
    load: () => structuredClone(data),
    save: (d) => { data = structuredClone(d); },
  };
}

/// Append a notification to the store.
export function appendNotification(store, notification) {
  const data = store.load();
  data.notifications.unshift(notification); // newest first
  // Cap at 1000 notifications (drop oldest).
  if (data.notifications.length > 1000) {
    data.notifications = data.notifications.slice(0, 1000);
  }
  store.save(data);
}

/// Get notifications for an address (newest first).
export function getNotifications(store, address, { limit = 50, unreadOnly = false } = {}) {
  const data = store.load();
  const lower = address.toLowerCase();
  let results = data.notifications.filter((n) => n.recipients.includes(lower));
  if (unreadOnly) {
    results = results.filter((n) => !n.read);
  }
  return results.slice(0, limit);
}

/// Count unread notifications for an address.
export function countUnread(store, address) {
  const data = store.load();
  const lower = address.toLowerCase();
  return data.notifications.filter((n) => n.recipients.includes(lower) && !n.read).length;
}

/// Mark all notifications as read for an address.
export function markAllRead(store, address) {
  const data = store.load();
  const lower = address.toLowerCase();
  data.notifications = data.notifications.map((n) => {
    if (n.recipients.includes(lower)) {
      return { ...n, read: true };
    }
    return n;
  });
  store.save(data);
}

/// Get user preferences (returns defaults if not set).
export function getPrefs(store, address) {
  const data = store.load();
  const lower = address.toLowerCase();
  return data.prefs[lower] ?? null; // null = use defaults
}

/// Set user preferences.
export function setPrefs(store, address, prefs) {
  const data = store.load();
  const lower = address.toLowerCase();
  data.prefs[lower] = prefs;
  store.save(data);
}

/// Register an Expo push token for an address (idempotent, max 5 devices).
export function registerPushToken(store, address, token) {
  const clean = String(token ?? '').trim();
  if (!/^ExponentPushToken\[[^\]]+\]$|^ExpoPushToken\[[^\]]+\]$/.test(clean)) {
    throw new Error('invalid Expo push token');
  }
  const data = store.load();
  const lower = address.toLowerCase();
  data.pushTokens = data.pushTokens ?? {};
  const list = (data.pushTokens[lower] ?? []).filter((t) => t !== clean);
  list.unshift(clean);
  data.pushTokens[lower] = list.slice(0, 5);
  store.save(data);
  return data.pushTokens[lower];
}

/// Remove an Expo push token for an address.
export function unregisterPushToken(store, address, token) {
  const data = store.load();
  const lower = address.toLowerCase();
  data.pushTokens = data.pushTokens ?? {};
  const before = data.pushTokens[lower] ?? [];
  data.pushTokens[lower] = before.filter((t) => t !== token);
  store.save(data);
  return data.pushTokens[lower];
}

/// Push tokens registered for an address.
export function getPushTokens(store, address) {
  const data = store.load();
  return (data.pushTokens ?? {})[address.toLowerCase()] ?? [];
}
