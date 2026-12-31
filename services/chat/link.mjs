// Sign-link encoder for the agreement flow.
//
// `prepare`/`confirm` never send a transaction. They return a `signUrl` that opens the
// OpenShop web app with the prepared request (and the canonical draft it was built from)
// in the URL hash. The web page re-derives and verifies the terms hash, shows the exact
// on-chain values, and lets the *user's own wallet* sign `createAgreement`.
//
// The hash (not the query string) keeps the payload out of server logs and referrers.
// It contains public deal terms only — no keys, no secrets.

export const SIGN_PAGE_PATH = '/deal/new';

/// Custom URL scheme registered by the Expo app (`mobile/app.json`).
export const APP_SCHEME = 'openshop';

export function webBaseUrl() {
  return (process.env.OPENSHOP_WEB_URL || 'https://openshop.ng').replace(/\/+$/, '');
}

export function encodeSignPayload(payload) {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeSignPayload(encoded) {
  const parsed = JSON.parse(Buffer.from(String(encoded ?? ''), 'base64url').toString('utf8'));
  if (!parsed || parsed.v !== 1 || !parsed.request || !parsed.draft) {
    throw new Error('unsupported or incomplete sign payload');
  }
  return parsed;
}

function encodeFor({ request, summary, draft, expiresAt }) {
  if (!request || !draft) throw new Error('sign link requires request and draft');
  const payload = { v: 1, draft, summary: summary ?? null, request };
  // Pending-approval sign links carry the confirm-token expiry so the page can show
  // a countdown and an "expired, re-prepare" state instead of a silent failure.
  if (expiresAt) payload.expiresAt = expiresAt;
  return encodeSignPayload(payload);
}

/// Build the human-facing sign URL. `draft` is the canonical normalized draft the request
/// was derived from, so the web page can recompute the terms hash and reject a tampered link.
export function signUrlFor(payload) {
  return `${webBaseUrl()}${SIGN_PAGE_PATH}#${encodeFor(payload)}`;
}

/// Same payload, addressed to the mobile app instead of the web page. A custom scheme opens
/// the installed app directly; when a chat client will not linkify it, the user can paste the
/// web `signUrl` into the app instead. Universal (`https`) links need associated-domain
/// hosting, which is a deploy step.
export function appSignUrlFor(payload) {
  return `${APP_SCHEME}://sign#${encodeFor(payload)}`;
}

export default {
  signUrlFor,
  appSignUrlFor,
  encodeSignPayload,
  decodeSignPayload,
  webBaseUrl,
  SIGN_PAGE_PATH,
  APP_SCHEME,
};
