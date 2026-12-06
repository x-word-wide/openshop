// OAuth/OIDC helpers for OpenShop social sign-in (build plan §4.1: "OAuth state + PKCE").
//
// Every social method maps to the *same* ERC-4337 Smart Account — the login is a key to the
// account, not the account itself, and the OAuth provider never holds funds. These helpers
// cover the CSRF/PKCE handshake + Google ID-token verification; they are provider-agnostic
// where possible and return only a verified external identity (`sub`), which the account SDK
// then binds to a session key (via PolicyAdapter) — never directly to funds.
import crypto from 'node:crypto';

/// Timing-safe string compare.
export function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

/// Random URL-safe `state` (CSRF). Bind to the session and verify on the callback.
export function generateState(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

/// PKCE (RFC 7636, S256) pair. Store `codeVerifier` server-side; send `codeChallenge`.
export function generatePkce() {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

/// Exchange an authorization code for tokens (provider-agnostic; uses global fetch).
export async function exchangeCode({
  code,
  codeVerifier,
  clientId,
  clientSecret,
  redirectUri,
  tokenUrl,
}) {
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: codeVerifier,
      ...(clientSecret ? { client_secret: clientSecret } : {}),
    }),
  });
  const json = await res.json();
  if (!res.ok) {
    const err = json?.error_description || json?.error || `token exchange ${res.status}`;
    throw new Error(err);
  }
  return json; // { access_token, id_token, ... }
}

/// Verify a Google ID token via Google's official `tokeninfo` endpoint and return the
/// verified identity. Production should upgrade to local JWKS (RS256) verification with
/// key rotation + audience/issuer/expiry checks; this is the zero-crypto fallback.
export async function verifyGoogleIdToken(idToken, clientId) {
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
  );
  const claims = await res.json();
  if (!res.ok || claims.error_description) {
    throw new Error(claims.error_description || `id_token invalid (${res.status})`);
  }
  if (claims.aud !== clientId) throw new Error('id_token audience mismatch');
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') {
    throw new Error('id_token issuer mismatch');
  }
  if (claims.exp && Date.now() / 1000 > Number(claims.exp)) throw new Error('id_token expired');
  return { sub: claims.sub, email: claims.email, emailVerified: claims.email_verified === 'true' || claims.email_verified === true };
}

export default { safeEqual, generateState, generatePkce, exchangeCode, verifyGoogleIdToken };
