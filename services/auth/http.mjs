#!/usr/bin/env node
// OpenShop auth HTTP server — exposes the social sign-in primitives (build plan §4.1)
// over HTTP so web/mobile clients can actually use them.
//
// Every method (Google OAuth, Telegram, email/phone OTP) verifies an external identity and
// issues an opaque session token. The session is a *key to the account*, not the account:
// binding a verified identity to a Smart Account session key (via PolicyAdapter) is the
// account SDK's job and depends on a deployed factory + bundler (deploy gate #1).
//
// Security (build plan §4.1):
//   - OAuth: CSRF `state` bound server-side + PKCE S256; state is single-use (replay-safe).
//   - Telegram: HMAC-SHA256 over sorted data_check_string, timing-safe, auth_date freshness.
//   - OTP: salted SHA-256 hashes (never plaintext), timing-safe compare, 10-min TTL,
//     single-use challenges, per-destination + per-IP rate limits.
//   - Sessions: opaque 256-bit tokens, TTL, explicit revocation.
//
// Env:
//   AUTH_PORT (default 3012), AUTH_HOST (default 127.0.0.1)
//   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   (required for /auth/oauth/*)
//   APPLE_CLIENT_ID / APPLE_TEAM_ID / APPLE_KEY_ID / APPLE_PRIVATE_KEY
//                                             (required for /auth/apple/*)
//   TELEGRAM_BOT_TOKEN                        (required for /auth/telegram/verify)
//   AUTH_SESSION_TTL_MS (default 7 days), AUTH_WEB_URL (where callbacks redirect)
//
// Run: node services/auth/http.mjs

import { createServer } from 'node:http';
import crypto from 'node:crypto';
import {
  safeEqual,
  generateState,
  generatePkce,
  exchangeCode,
  verifyGoogleIdToken,
} from './oauth.mjs';
import {
  appleClientSecret,
  appleAuthorizeUrl,
  verifyAppleIdToken,
} from './apple.mjs';
import { verifyTelegramLogin } from './telegram.mjs';
import { generateOtp, hashOtp, verifyOtp } from './otp.mjs';
import { verifyMessage } from 'viem';
import {
  RestoreError,
  loadRestoreStoreFromDisk,
  normalizePhone,
  phoneHashOf,
  publicProfileView,
} from '../restore/store.mjs';
import {
  createTermiiDelivery,
  verifyTermiiManagedOtp,
} from './termii.mjs';

const PORT = Number(process.env.AUTH_PORT || 3012);
const HOST = process.env.AUTH_HOST || '127.0.0.1';
const SESSION_TTL_MS = Number(process.env.AUTH_SESSION_TTL_MS || 7 * 24 * 60 * 60 * 1000);
const WEB_URL = process.env.AUTH_WEB_URL || 'http://localhost:3000';
const MAX_BODY = 64 * 1024; // 64 KiB

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const APPLE_CLIENT_ID = process.env.APPLE_CLIENT_ID || '';
const APPLE_TEAM_ID = process.env.APPLE_TEAM_ID || '';
const APPLE_KEY_ID = process.env.APPLE_KEY_ID || '';
const APPLE_PRIVATE_KEY = process.env.APPLE_PRIVATE_KEY || '';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

// --------------------------------------------------------------------------- stores

/// In-memory stores. Single-instance by design; swap for Redis in production.
export function createStore({ now = () => Date.now(), ttlMs = SESSION_TTL_MS } = {}) {
  const sessions = new Map(); // token -> { identity, createdAt, expiresAt }
  const oauthStates = new Map(); // state -> { codeVerifier, redirectUri, createdAt }
  const otpChallenges = new Map(); // challengeId -> { hash, salt, destination, channel, issuedAt, used }
  const usedNonces = new Map(); // nonce -> expiresAt (replay cache)
  const rateBuckets = new Map(); // key -> { count, resetAt }

  function sweep() {
    const t = now();
    for (const [k, v] of sessions) if (v.expiresAt <= t) sessions.delete(k);
    for (const [k, v] of oauthStates) if (t - v.createdAt > 10 * 60 * 1000) oauthStates.delete(k);
    for (const [k, v] of otpChallenges) if (v.used || t - v.issuedAt > 15 * 60 * 1000) otpChallenges.delete(k);
    for (const [k, exp] of usedNonces) if (exp <= t) usedNonces.delete(k);
  }

  return {
    now,
    sweep,

    // -- sessions
    issueSession(identity) {
      const token = crypto.randomBytes(32).toString('base64url');
      const createdAt = now();
      sessions.set(token, { identity, createdAt, expiresAt: createdAt + ttlMs });
      return { token, expiresAt: createdAt + ttlMs };
    },
    getSession(token) {
      sweep();
      const s = sessions.get(token);
      return s && s.expiresAt > now() ? s : null;
    },
    revokeSession(token) {
      return sessions.delete(token);
    },

    // -- OAuth state (single-use, 10-min TTL)
    putOauthState(state, data) {
      oauthStates.set(state, { ...data, createdAt: now() });
    },
    takeOauthState(state) {
      sweep();
      const entry = oauthStates.get(state);
      if (!entry) return null;
      oauthStates.delete(state); // single use — replay-safe
      if (now() - entry.createdAt > 10 * 60 * 1000) return null;
      return entry;
    },

    // -- OTP challenges (single-use)
    putOtpChallenge(challengeId, data) {
      otpChallenges.set(challengeId, { ...data, issuedAt: now(), used: false });
    },
    takeOtpChallenge(challengeId) {
      sweep();
      const entry = otpChallenges.get(challengeId);
      if (!entry || entry.used) return null;
      otpChallenges.delete(challengeId);
      return entry;
    },

    // -- replay nonce cache
    nonceSeen(nonce, ttlMs = 5 * 60 * 1000) {
      sweep();
      if (usedNonces.has(nonce)) return true;
      usedNonces.set(nonce, now() + ttlMs);
      return false;
    },

    // -- rate limiting (fixed window)
    rateLimit(key, { max, windowMs }) {
      sweep();
      const t = now();
      const bucket = rateBuckets.get(key);
      if (!bucket || bucket.resetAt <= t) {
        rateBuckets.set(key, { count: 1, resetAt: t + windowMs });
        return { ok: true, remaining: max - 1 };
      }
      bucket.count += 1;
      return { ok: bucket.count <= max, remaining: Math.max(0, max - bucket.count) };
    },
  };
}

// --------------------------------------------------------------------------- helpers

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function send(res, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function readForm(req) {
  return readBody(req).then((raw) => Object.fromEntries(new URLSearchParams(raw)));
}

function bearer(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

function clientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

// --------------------------------------------------------------------------- server

/// Dependency-injected factory so tests can run without network or credentials.
/// `deliver({ channel, destination, code })` sends the OTP (email/SMS provider) — inject
/// your provider; the default logs to stdout (dev only).
export function createAuthServer({
  store = createStore(),
  // BuyChat recovery store (services/restore/store.mjs); undefined = load the
  // importer output from disk when present, null = restore disabled (503s).
  restore = undefined,
  deliver = async ({ channel, destination, code }) => {
    process.stdout.write(`[openshop-auth] OTP for ${channel}:${destination}: ${code}\n`);
  },
  google = { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET },
  apple = {
    clientId: APPLE_CLIENT_ID,
    teamId: APPLE_TEAM_ID,
    keyId: APPLE_KEY_ID,
    privateKey: APPLE_PRIVATE_KEY,
  },
  telegram = { botToken: TELEGRAM_BOT_TOKEN },
  rateLimits = {
    otpRequestPerIp: { max: 5, windowMs: 10 * 60 * 1000 },
    otpRequestPerDestination: { max: 3, windowMs: 10 * 60 * 1000 },
    verifyPerIp: { max: 10, windowMs: 10 * 60 * 1000 },
  },
} = {}) {
  const restoreStore = restore === undefined ? loadRestoreStoreFromDisk() : restore;
  // Single-use wallet-signature challenges for restore claims:
  // nonce -> { phoneHash, wallet, message, expiresAt }
  const restoreChallenges = new Map();

  return createServer(async (req, res) => {
    setCors(res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const path = url.pathname;

    try {
      // -- health
      if (path === '/healthz') {
        return send(res, 200, {
          ok: true,
          server: 'openshop-auth',
          providers: {
            google: Boolean(google.clientId),
            apple: Boolean(apple.clientId && apple.teamId && apple.keyId && apple.privateKey),
            telegram: Boolean(telegram.botToken),
            otp: true,
            restore: Boolean(restoreStore),
          },
        });
      }

      // -- OAuth start (Google)
      if (req.method === 'POST' && path === '/auth/oauth/start') {
        if (!google.clientId) return send(res, 503, { error: 'GOOGLE_CLIENT_ID not configured' });
        const body = await readJson(req);
        const redirectUri = body.redirectUri || `${WEB_URL}/auth/oauth/callback`;
        const state = generateState();
        const { codeVerifier, codeChallenge } = generatePkce();
        store.putOauthState(state, { codeVerifier, redirectUri });
        const authorizeUrl =
          `${GOOGLE_AUTHORIZE_URL}?` +
          new URLSearchParams({
            client_id: google.clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: 'openid email profile',
            state,
            code_challenge: codeChallenge,
            code_challenge_method: 'S256',
          });
        return send(res, 200, { authorizeUrl, state });
      }

      // -- OAuth callback (Google)
      if (req.method === 'GET' && path === '/auth/oauth/callback') {
        if (!google.clientId || !google.clientSecret) {
          return send(res, 503, { error: 'GOOGLE_CLIENT_ID/SECRET not configured' });
        }
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');
        if (!code || !state) return send(res, 400, { error: 'missing code or state' });
        const entry = store.takeOauthState(state);
        if (!entry) return send(res, 400, { error: 'invalid or expired state (replay?)' });
        let tokens;
        try {
          tokens = await exchangeCode({
            code,
            codeVerifier: entry.codeVerifier,
            clientId: google.clientId,
            clientSecret: google.clientSecret,
            redirectUri: entry.redirectUri,
            tokenUrl: GOOGLE_TOKEN_URL,
          });
        } catch (e) {
          return send(res, 401, { error: `token exchange failed: ${e.message}` });
        }
        if (!tokens.id_token) return send(res, 401, { error: 'no id_token in response' });
        let identity;
        try {
          identity = await verifyGoogleIdToken(tokens.id_token, google.clientId);
        } catch (e) {
          return send(res, 401, { error: `id_token invalid: ${e.message}` });
        }
        const session = store.issueSession({ method: 'google', sub: identity.sub, email: identity.email });
        // Browser flow: redirect back to the web app with the session token.
        const target = `${WEB_URL}/?auth=google&session=${encodeURIComponent(session.token)}`;
        res.writeHead(302, { Location: target });
        return res.end();
      }

      // -- Sign in with Apple start
      if (req.method === 'POST' && path === '/auth/apple/start') {
        if (!apple.clientId) return send(res, 503, { error: 'APPLE_CLIENT_ID not configured' });
        const body = await readJson(req);
        const redirectUri = body.redirectUri || `${WEB_URL}/auth/apple/callback`;
        const state = generateState();
        store.putOauthState(state, { redirectUri, provider: 'apple' });
        return send(res, 200, {
          authorizeUrl: appleAuthorizeUrl({ clientId: apple.clientId, redirectUri, state }),
          state,
        });
      }

      // -- Sign in with Apple callback (Apple posts a form_post)
      if (req.method === 'POST' && path === '/auth/apple/callback') {
        if (!apple.clientId) return send(res, 503, { error: 'APPLE_CLIENT_ID not configured' });
        const form = await readForm(req);
        const { code, id_token: idToken, state } = form;
        if (!idToken || !state) return send(res, 400, { error: 'missing id_token or state' });
        const entry = store.takeOauthState(state);
        if (!entry || entry.provider !== 'apple') {
          return send(res, 400, { error: 'invalid or expired state (replay?)' });
        }
        if (code) {
          try {
            appleClientSecret(apple);
            // Token exchange is validated by the signed id_token below; exchanging the
            // code keeps Apple's audit trail complete when all credentials are present.
            await fetch('https://appleid.apple.com/auth/token', {
              method: 'POST',
              headers: { 'content-type': 'application/x-www-form-urlencoded' },
              body: new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                redirect_uri: entry.redirectUri,
                client_id: apple.clientId,
                client_secret: appleClientSecret(apple),
              }),
            });
          } catch {
            // Non-fatal: identity is established from the signed id_token.
          }
        }
        let identity;
        try {
          identity = await verifyAppleIdToken(idToken, apple.clientId);
        } catch (e) {
          return send(res, 401, { error: `id_token invalid: ${e.message}` });
        }
        const session = store.issueSession({
          method: 'apple',
          sub: identity.sub,
          email: identity.email,
        });
        res.writeHead(302, { Location: `${WEB_URL}/?auth=apple&session=${encodeURIComponent(session.token)}` });
        return res.end();
      }

      // -- Telegram Login Widget verification
      if (req.method === 'POST' && path === '/auth/telegram/verify') {
        if (!telegram.botToken) return send(res, 503, { error: 'TELEGRAM_BOT_TOKEN not configured' });
        const rl = store.rateLimit(`tg:${clientIp(req)}`, rateLimits.verifyPerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const authData = await readJson(req);
        let user;
        try {
          user = verifyTelegramLogin(authData, telegram.botToken);
        } catch (e) {
          return send(res, 401, { error: e.message });
        }
        const session = store.issueSession({ method: 'telegram', id: user.id, username: user.username });
        return send(res, 200, { session, user });
      }

      // -- OTP request (email or phone)
      if (req.method === 'POST' && path === '/auth/otp/request') {
        const rlIp = store.rateLimit(`otp-ip:${clientIp(req)}`, rateLimits.otpRequestPerIp);
        if (!rlIp.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const channel = body.channel === 'sms' || body.channel === 'phone' ? 'phone' : body.channel === 'email' ? 'email' : null;
        if (!channel) return send(res, 400, { error: 'channel must be "email" or "phone"' });
        const rawDestination = String(body.destination || '').trim();
        if (!rawDestination) return send(res, 400, { error: 'destination required' });
        let destination;
        if (channel === 'phone') {
          destination = normalizePhone(rawDestination);
          if (!destination) return send(res, 400, { error: 'enter a valid phone number' });
        } else {
          destination = rawDestination.toLowerCase();
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destination)) {
            return send(res, 400, { error: 'enter a valid email address' });
          }
        }
        const rlDest = store.rateLimit(`otp-dest:${channel}:${destination}`, rateLimits.otpRequestPerDestination);
        if (!rlDest.ok) return send(res, 429, { error: 'rate limited for this destination' });
        const code = generateOtp();
        const salt = crypto.randomBytes(16).toString('hex');
        const challengeId = crypto.randomBytes(16).toString('base64url');
        store.putOtpChallenge(challengeId, {
          hash: hashOtp(code, salt),
          salt,
          destination,
          channel,
        });
        let delivery;
        try {
          delivery = await deliver({ channel, destination, code });
        } catch (e) {
          return send(res, 502, { error: `delivery failed: ${e.message}` });
        }
        // Managed Termii OTP: verify against the provider pinId, not the local code.
        if (delivery?.pinId) {
          const entry = store.takeOtpChallenge(challengeId);
          if (entry) store.putOtpChallenge(challengeId, { ...entry, pinId: delivery.pinId });
        }
        return send(res, 200, { challengeId, expiresInMs: 10 * 60 * 1000, destination });
      }

      // -- OTP verify
      if (req.method === 'POST' && path === '/auth/otp/verify') {
        const rl = store.rateLimit(`otp-verify:${clientIp(req)}`, rateLimits.verifyPerIp);
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const challenge = store.takeOtpChallenge(String(body.challengeId || ''));
        if (!challenge) return send(res, 400, { error: 'invalid or already-used challenge' });
        const ok = challenge.pinId
          ? await verifyTermiiManagedOtp({
              pinId: challenge.pinId,
              pin: String(body.code || ''),
              apiKey: process.env.TERMII_API_KEY || '',
            })
          : verifyOtp(String(body.code || ''), challenge.hash, challenge.salt, {
              issuedAt: challenge.issuedAt,
            });
        if (!ok) return send(res, 401, { error: 'invalid or expired code' });
        const session = store.issueSession({
          method: challenge.channel === 'email' ? 'email' : 'phone',
          destination: challenge.destination,
        });
        return send(res, 200, { session });
      }

      // -- BuyChat account recovery (legacy profile -> wallet binding) --------
      // Proof = phone OTP session (proves the phone) + a wallet signature over
      // a server-issued challenge (proves the wallet). Neither alone is enough.
      const phoneSession = () => {
        const token = bearer(req);
        const s = token ? store.getSession(token) : null;
        if (!s || s.identity?.method !== 'phone' || !s.identity?.destination) return null;
        return { phoneHash: phoneHashOf(s.identity.destination) };
      };

      if (req.method === 'POST' && path === '/restore/lookup') {
        if (!restoreStore) return send(res, 503, { error: 'account restore is not configured' });
        const rl = store.rateLimit(`restore-lookup:${clientIp(req)}`, { max: 20, windowMs: 10 * 60 * 1000 });
        if (!rl.ok) return send(res, 429, { error: 'rate limited' });
        const body = await readJson(req);
        const profile = restoreStore.findByPhone(String(body.phone || ''));
        if (!profile) return send(res, 200, { found: false });
        return send(res, 200, {
          found: true,
          maskedName: profile.firstNameInitial ? `${profile.firstNameInitial}•••` : 'BuyChat member',
          phoneMask: profile.phoneMask,
          isVendor: Boolean(profile.isVendor || profile.vendor),
          city: profile.city ?? null,
          claimed: Boolean(restoreStore.walletForLegacy(profile.legacyId)),
          suspended: Boolean(profile.isSuspended),
        });
      }

      if (req.method === 'GET' && path === '/restore/me') {
        if (!restoreStore) return send(res, 503, { error: 'account restore is not configured' });
        const auth = phoneSession();
        if (!auth) return send(res, 401, { error: 'phone-verified session required' });
        const profile = restoreStore.findByPhoneHash(auth.phoneHash);
        if (!profile) return send(res, 200, { found: false });
        const boundWallet = restoreStore.walletForLegacy(profile.legacyId);
        const walletParam = url.searchParams.get('wallet')?.toLowerCase() || null;
        return send(res, 200, {
          found: true,
          bound: Boolean(boundWallet),
          boundToYou: walletParam ? boundWallet === walletParam : undefined,
          suspended: Boolean(profile.isSuspended),
          profile: publicProfileView(profile),
        });
      }

      if (req.method === 'GET' && path === '/restore/challenge') {
        if (!restoreStore) return send(res, 503, { error: 'account restore is not configured' });
        const auth = phoneSession();
        if (!auth) return send(res, 401, { error: 'phone-verified session required' });
        const wallet = String(url.searchParams.get('wallet') || '');
        if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return send(res, 400, { error: 'valid wallet address required' });
        const profile = restoreStore.findByPhoneHash(auth.phoneHash);
        if (!profile) return send(res, 404, { error: 'no BuyChat profile for this phone' });
        if (profile.isSuspended) return send(res, 403, { error: 'this BuyChat account is suspended — contact support to restore it', code: 'suspended' });
        const boundWallet = restoreStore.walletForLegacy(profile.legacyId);
        if (boundWallet && boundWallet !== wallet.toLowerCase()) {
          return send(res, 409, { error: 'this profile is already linked to a different wallet', code: 'already-claimed' });
        }
        if (boundWallet) return send(res, 200, { alreadyBound: true, profile: publicProfileView(profile) });
        const t = Date.now();
        for (const [k, v] of restoreChallenges) if (v.expiresAt <= t) restoreChallenges.delete(k);
        const nonce = crypto.randomBytes(16).toString('base64url');
        const message = `BuyChat account restore\nwallet:${wallet.toLowerCase()}\nnonce:${nonce}`;
        restoreChallenges.set(nonce, { phoneHash: auth.phoneHash, wallet: wallet.toLowerCase(), message, expiresAt: t + 10 * 60 * 1000 });
        return send(res, 200, { nonce, message, expiresInMs: 10 * 60 * 1000 });
      }

      if (req.method === 'POST' && path === '/restore/claim') {
        if (!restoreStore) return send(res, 503, { error: 'account restore is not configured' });
        const auth = phoneSession();
        if (!auth) return send(res, 401, { error: 'phone-verified session required' });
        const body = await readJson(req);
        const nonce = String(body.nonce || '');
        const record = restoreChallenges.get(nonce);
        if (!record || record.expiresAt <= Date.now()) {
          restoreChallenges.delete(nonce);
          return send(res, 400, { error: 'invalid or expired challenge' });
        }
        if (record.phoneHash !== auth.phoneHash) return send(res, 403, { error: 'challenge was issued for a different phone' });
        let ok = false;
        try {
          ok = await verifyMessage({
            address: record.wallet,
            message: record.message,
            signature: String(body.signature || ''),
          });
        } catch {
          ok = false;
        }
        if (!ok) return send(res, 401, { error: 'wallet signature verification failed' });
        restoreChallenges.delete(nonce);
        const profile = restoreStore.findByPhoneHash(auth.phoneHash);
        if (!profile) return send(res, 404, { error: 'no BuyChat profile for this phone' });
        try {
          const result = restoreStore.claim(profile.legacyId, record.wallet);
          return send(res, 200, { ok: true, alreadyBound: result.alreadyBound, profile: publicProfileView(result.profile) });
        } catch (e) {
          if (e instanceof RestoreError) return send(res, e.status, { error: e.message, code: e.code });
          throw e;
        }
      }

      if (req.method === 'GET' && path === '/restore/by-wallet') {
        if (!restoreStore) return send(res, 503, { error: 'account restore is not configured' });
        const wallet = String(url.searchParams.get('wallet') || '');
        if (!/^0x[0-9a-fA-F]{40}$/.test(wallet)) return send(res, 400, { error: 'valid wallet address required' });
        const profile = restoreStore.legacyForWallet(wallet);
        return send(res, 200, { bound: Boolean(profile), profile: profile ? publicProfileView(profile) : null });
      }

      // -- Session introspection
      if (req.method === 'GET' && path === '/auth/session') {
        const token = bearer(req);
        if (!token) return send(res, 401, { error: 'missing bearer token' });
        const s = store.getSession(token);
        if (!s) return send(res, 401, { error: 'invalid or expired session' });
        return send(res, 200, { identity: s.identity, expiresAt: s.expiresAt });
      }

      // -- Logout
      if (req.method === 'POST' && path === '/auth/logout') {
        const token = bearer(req);
        const revoked = token ? store.revokeSession(token) : false;
        return send(res, 200, { revoked });
      }

      res.setHeader('Allow', 'GET, POST, OPTIONS');
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      if (e.message === 'payload too large') return send(res, 413, { error: e.message });
      return send(res, 500, { error: e.message });
    }
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('invalid JSON body');
  }
}

export function start() {
  const termiiConfigured = Boolean(process.env.TERMII_API_KEY);
  const deliver = process.env.TERMII_API_KEY
    ? createTermiiDelivery()
    : async ({ channel, destination, code }) => {
        process.stdout.write(`[openshop-auth] OTP for ${channel}:${destination}: ${code}\n`);
      };
  const server = createAuthServer({ deliver });
  server.listen(PORT, HOST, () => {
    const configured = [
      GOOGLE_CLIENT_ID ? 'google' : null, // use env consts directly — `google` is a factory param default, not in scope here 
      TELEGRAM_BOT_TOKEN ? 'telegram' : null,
      'otp',
      termiiConfigured ? 'sms:termii' : 'sms:log-only',
    ].filter(Boolean);
    process.stdout.write(
      `openshop-auth on http://${HOST}:${PORT} — providers: ${configured.join(', ')}\n`,
    );
  });
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  start();
}

export default { createAuthServer, createStore, start };
