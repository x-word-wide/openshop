import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { appleClientSecret, appleAuthorizeUrl, verifyAppleIdToken } from './apple.mjs';

// --- appleAuthorizeUrl
{
  const url = new URL(
    appleAuthorizeUrl({
      clientId: 'ng.buychat.signin',
      redirectUri: 'https://buychat.ng/auth/apple/callback',
      state: 'abc123',
    }),
  );
  assert.equal(url.origin + url.pathname, 'https://appleid.apple.com/auth/authorize');
  assert.equal(url.searchParams.get('response_mode'), 'form_post');
  assert.equal(url.searchParams.get('response_type'), 'code id_token');
  assert.equal(url.searchParams.get('state'), 'abc123');
  assert.equal(url.searchParams.get('scope'), 'name email');
}

// --- appleClientSecret (ES256 JWT)
{
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
  const secret = appleClientSecret({
    clientId: 'ng.buychat.signin',
    teamId: 'TEAM123',
    keyId: 'KEY123',
    privateKey: pem.replace(/\n/g, '\\n'), // env-style escaped newlines
    now: () => 1_700_000_000_000,
  });
  const [headerB64, payloadB64, sigB64] = secret.split('.');
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(header.kid, 'KEY123');
  assert.equal(payload.iss, 'TEAM123');
  assert.equal(payload.sub, 'ng.buychat.signin');
  assert.equal(payload.aud, 'https://appleid.apple.com');
  const ok = crypto
    .createVerify('SHA256')
    .update(`${headerB64}.${payloadB64}`)
    .verify({ key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sigB64, 'base64url'));
  assert.equal(ok, true);
}

// --- verifyAppleIdToken (RS256 against mocked JWKS)
{
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'apple-key-1', use: 'sig', alg: 'RS256' };
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'apple-key-1' })).toString('base64url');
  const claims = Buffer.from(
    JSON.stringify({
      iss: 'https://appleid.apple.com',
      aud: 'ng.buychat.signin',
      sub: '001234.apple',
      email: 'user@example.com',
      email_verified: 'true',
      exp: Math.floor(Date.now() / 1000) + 600,
    }),
  ).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`);
  const sig = signer.sign(privateKey).toString('base64url');
  const idToken = `${header}.${claims}.${sig}`;

  const fetchFn = async (url) => {
    assert.equal(url, 'https://appleid.apple.com/auth/keys');
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  };
  const identity = await verifyAppleIdToken(idToken, 'ng.buychat.signin', { fetchFn });
  assert.equal(identity.sub, '001234.apple');
  assert.equal(identity.email, 'user@example.com');
  assert.equal(identity.emailVerified, true);

  await assert.rejects(
    () => verifyAppleIdToken(idToken, 'wrong.client', { fetchFn }),
    /audience mismatch/,
  );
}

console.log('apple auth ok');
