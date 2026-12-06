// Sign-link encoder for the BYO-AI agreement flow.
//
// `prepare`/`confirm` never send a transaction. They return a `signUrl` that opens the
// OpenShop web app with the prepared request (and the canonical draft it was built from)
// in the URL hash. The web page re-derives and verifies the terms hash, shows the exact
// on-chain values, and lets the *user's own wallet* sign `createAgreement`.
//
// The hash (not the query string) keeps the payload out of server logs and referrers.
// It contains public deal terms only — no keys, no secrets.

export const SIGN_PAGE_PATH = '/deal/new';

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

/// Build the human-facing sign URL. `draft` is the canonical normalized draft the request
/// was derived from, so the web page can recompute the terms hash and reject a tampered link.
export function signUrlFor({ request, summary, draft }) {
  if (!request || !draft) throw new Error('signUrlFor requires request and draft');
  const encoded = encodeSignPayload({ v: 1, draft, summary: summary ?? null, request });
  return `${webBaseUrl()}${SIGN_PAGE_PATH}#${encoded}`;
}

export default { signUrlFor, encodeSignPayload, decodeSignPayload, webBaseUrl, SIGN_PAGE_PATH };
