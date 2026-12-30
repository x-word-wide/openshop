// Sign in with Apple (OAuth + OIDC) helpers.
//
// Apple requires a client_secret signed with ES256 using the Service ID's private key.
// Env (on the auth server):
//   APPLE_CLIENT_ID   - Services ID, e.g. ng.buychat.signin
//   APPLE_TEAM_ID     - Apple Developer Team ID
//   APPLE_KEY_ID      - Key ID from the Sign in with Apple private key
//   APPLE_PRIVATE_KEY - PEM private key (literal \n is accepted)
//
// Callback: Apple posts `code`, `id_token` and `state` as application/x-www-form-urlencoded
// to /auth/apple/callback (response_mode=form_post). The id_token is verified against
// Apple's JWKS before a session is issued.

import crypto from 'node:crypto';

const APPLE_AUTHORIZE_URL = 'https://appleid.apple.com/auth/authorize';
const APPLE_JWKS_URL = 'https://appleid.apple.com/auth/keys';
const APPLE_ISSUER = 'https://appleid.apple.com';

function b64url(input) {
  return Buffer.from(input).toString('base64url');
}

/// Build the ES256 client_secret JWT Apple expects for token exchange.
export function appleClientSecret({ clientId, teamId, keyId, privateKey, now = () => Date.now() }) {
  if (!clientId || !teamId || !keyId || !privateKey) {
    throw new Error('Apple credentials are not configured');
  }
  const iat = Math.floor(now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: keyId }));
  const payload = b64url(
    JSON.stringify({
      iss: teamId,
      iat,
      exp: iat + 6 * 30 * 24 * 60 * 60, // Apple allows up to 6 months
      aud: APPLE_ISSUER,
      sub: clientId,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const pem = privateKey.includes('\\n') ? privateKey.replace(/\\n/g, '\n') : privateKey;
  const signature = crypto
    .createSign('SHA256')
    .update(signingInput)
    .sign({ key: pem, dsaEncoding: 'ieee-p1363' }, 'base64url');
  return `${signingInput}.${signature}`;
}

/// Authorization URL for Apple's form_post flow.
export function appleAuthorizeUrl({ clientId, redirectUri, state }) {
  return (
    `${APPLE_AUTHORIZE_URL}?` +
    new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code id_token',
      response_mode: 'form_post',
      scope: 'name email',
      state,
    })
  );
}

/// Verify an Apple identity token against Apple's JWKS and return the identity.
export async function verifyAppleIdToken(idToken, clientId, { fetchFn = fetch, now = () => Date.now() } = {}) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw new Error('malformed id_token');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));

  if (header.alg !== 'RS256') throw new Error('unexpected id_token algorithm');
  if (claims.iss !== APPLE_ISSUER) throw new Error('id_token issuer mismatch');
  if (claims.aud !== clientId) throw new Error('id_token audience mismatch');
  if (claims.exp && now() / 1000 > Number(claims.exp)) throw new Error('id_token expired');

  const res = await fetchFn(APPLE_JWKS_URL);
  if (!res.ok) throw new Error(`apple jwks unavailable (${res.status})`);
  const { keys } = await res.json();
  const jwk = (keys || []).find((k) => k.kid === header.kid && k.kty === 'RSA' && k.use === 'sig');
  if (!jwk) throw new Error('id_token signing key not found');

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  const ok = verifier.verify(publicKey, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('id_token signature invalid');

  return {
    sub: claims.sub,
    email: claims.email,
    emailVerified: claims.email_verified === 'true' || claims.email_verified === true,
  };
}

export default { appleClientSecret, appleAuthorizeUrl, verifyAppleIdToken };
