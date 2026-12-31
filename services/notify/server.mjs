#!/usr/bin/env node
// OpenShop notification HTTP server — exposes the notification API over HTTP.
//
// Endpoints:
//   GET  /healthz                          — health check
//   GET  /api/v1/notifications/:address    — list notifications for an address
//   GET  /api/v1/notifications/:address/unread-count — unread count
//   POST /api/v1/notifications/:address/read-all     — mark all as read
//   GET  /api/v1/prefs/:address            — get user preferences
//   PUT  /api/v1/prefs/:address            — set user preferences
//   POST /api/v1/ingest                    — ingest an on-chain event (from indexer)
//
// Env:
//   NOTIFY_PORT (default 3015), NOTIFY_HOST (default 127.0.0.1)
//
// Run: node services/notify/run.mjs

import { createServer } from 'node:http';
import {
  createJsonStore,
  appendNotification,
  getNotifications,
  countUnread,
  markAllRead,
  getPrefs,
  setPrefs,
  registerPushToken,
  unregisterPushToken,
  getPushTokens,
} from './store.mjs';
import { createNotification, resolvePrefs, shouldDeliver, defaultPrefs } from './notify.mjs';

const PORT = Number(process.env.NOTIFY_PORT || 3015);
const HOST = process.env.NOTIFY_HOST || '127.0.0.1';
const MAX_BODY = 64 * 1024;
const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

const defaultStore = createJsonStore();

/// Send a stored notification to every registered device of its recipients.
/// Best-effort: push failures never fail the ingest call. Expo accepts batches of 100.
async function deliverPush(store, notification, fetchImpl = fetch) {
  const messages = [];
  for (const address of notification.recipients) {
    const prefs = resolvePrefs(getPrefs(store, address));
    if (!shouldDeliver(notification.type, prefs)) continue;
    const tokens = getPushTokens(store, address);
    for (const token of tokens) {
      messages.push({
        to: token,
        title: notification.title,
        body: notification.body,
        sound: 'default',
        data: {
          type: notification.type,
          notificationId: notification.id,
          approval: notification.type.startsWith('approval_'),
          ...(notification.args?.appLink ? { appLink: notification.args.appLink } : {}),
        },
      });
    }
  }
  for (let i = 0; i < messages.length; i += 100) {
    try {
      await fetchImpl(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(messages.slice(i, i + 100)),
      });
    } catch {
      /* push is best-effort */
    }
  }
  return messages.length;
}

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'cache-control': 'no-store',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

export function createNotifyServer({ store = defaultStore, fetchImpl = fetch } = {}) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const path = url.pathname;

    // Health check
    if (req.method === 'GET' && path === '/healthz') {
      return json(res, 200, { ok: true });
    }

    // List notifications
    const listMatch = path.match(/^\/api\/v1\/notifications\/(0x[a-fA-F0-9]{40})$/);
    if (req.method === 'GET' && listMatch) {
      const address = listMatch[1];
      const limit = Number(url.searchParams.get('limit') ?? 50);
      const unreadOnly = url.searchParams.get('unreadOnly') === 'true';
      const notifications = getNotifications(store, address, { limit, unreadOnly });
      return json(res, 200, { notifications });
    }

    // Unread count
    const countMatch = path.match(/^\/api\/v1\/notifications\/(0x[a-fA-F0-9]{40})\/unread-count$/);
    if (req.method === 'GET' && countMatch) {
      const address = countMatch[1];
      const count = countUnread(store, address);
      return json(res, 200, { count });
    }

    // Mark all as read
    const readAllMatch = path.match(/^\/api\/v1\/notifications\/(0x[a-fA-F0-9]{40})\/read-all$/);
    if (req.method === 'POST' && readAllMatch) {
      const address = readAllMatch[1];
      markAllRead(store, address);
      return json(res, 200, { ok: true });
    }

    // Get preferences
    const getPrefsMatch = path.match(/^\/api\/v1\/prefs\/(0x[a-fA-F0-9]{40})$/);
    if (req.method === 'GET' && getPrefsMatch) {
      const address = getPrefsMatch[1];
      const userPrefs = getPrefs(store, address);
      const prefs = resolvePrefs(userPrefs);
      return json(res, 200, { prefs });
    }

    // Set preferences
    if (req.method === 'PUT' && getPrefsMatch) {
      const address = getPrefsMatch[1];
      try {
        const body = await readBody(req);
        const { prefs } = JSON.parse(body);
        if (typeof prefs !== 'object' || prefs === null) {
          return json(res, 400, { error: 'prefs object required' });
        }
        setPrefs(store, address, prefs);
        return json(res, 200, { ok: true });
      } catch (err) {
        return json(res, 400, { error: err.message });
      }
    }

    // Register a device push token for an address
    const pushMatch = path.match(/^\/api\/v1\/push-token\/(0x[a-fA-F0-9]{40})$/);
    if (pushMatch) {
      const address = pushMatch[1];
      if (req.method === 'GET') {
        return json(res, 200, { tokens: getPushTokens(store, address) });
      }
      try {
        const body = await readBody(req);
        const { token } = JSON.parse(body);
        if (req.method === 'PUT') {
          return json(res, 200, { ok: true, tokens: registerPushToken(store, address, token) });
        }
        if (req.method === 'DELETE') {
          return json(res, 200, { ok: true, tokens: unregisterPushToken(store, address, token) });
        }
      } catch (err) {
        return json(res, 400, { error: err.message });
      }
    }

    // Ingest event (from indexer or the embedded host)
    if (req.method === 'POST' && path === '/api/v1/ingest') {
      try {
        const body = await readBody(req);
        const event = JSON.parse(body);
        if (!event.surface || !event.event) {
          return json(res, 400, { error: 'surface and event required' });
        }
        const notification = createNotification(event);
        if (!notification) {
          return json(res, 200, { ok: true, notification: null });
        }
        appendNotification(store, notification);
        const pushed = await deliverPush(store, notification, fetchImpl);
        return json(res, 200, { ok: true, notification, pushed });
      } catch (err) {
        return json(res, 400, { error: err.message });
      }
    }

    json(res, 404, { error: 'not found' });
  });
}

// Run if this is the main module
if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createNotifyServer();
  server.listen(PORT, HOST, () => {
    console.log(`notification API listening on http://${HOST}:${PORT}`);
    console.log(`  GET  /healthz`);
    console.log(`  GET  /api/v1/notifications/:address`);
    console.log(`  GET  /api/v1/notifications/:address/unread-count`);
    console.log(`  POST /api/v1/notifications/:address/read-all`);
    console.log(`  GET  /api/v1/prefs/:address`);
    console.log(`  PUT  /api/v1/prefs/:address`);
    console.log(`  PUT  /api/v1/push-token/:address`);
    console.log(`  DELETE /api/v1/push-token/:address`);
    console.log(`  POST /api/v1/ingest`);
  });

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      server.close(() => process.exit(0));
    });
  }
}
