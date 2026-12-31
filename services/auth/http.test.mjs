// Test-only: auth HTTP server — OAuth state/PKCE binding + replay, Telegram verify,
// OTP request/verify (rate limits, single-use challenges, TTL), session lifecycle.
// Runs a real server on an ephemeral port with injected deps (no network, no credentials).
import assert from 'node:assert';
import crypto from 'node:crypto';
import { createAuthServer, createStore } from './http.mjs';
import { verifyTelegramLogin } from './telegram.mjs';

// --------------------------------------------------------------------------- helpers

async function withServer(deps, fn) {
  const server = createAuthServer(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function req(base, method, path, { body, headers } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(headers || {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* non-JSON (e.g. 302) */
  }
  return { status: res.status, json, headers: res.headers };
}

function signedTelegramPayload(botToken, fields) {
  const secretKey = crypto.createHash('sha256').update(botToken).digest();
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join('\n');
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  return { ...fields, hash };
}

// --------------------------------------------------------------------------- 1. health

await withServer({}, async (base) => {
  const { status, json } = await req(base, 'GET', '/healthz');
  assert.strictEqual(status, 200);
  assert.strictEqual(json.ok, true);
  assert.strictEqual(json.providers.google, false); // no creds injected
  assert.strictEqual(json.providers.apple, false);
  assert.strictEqual(json.providers.telegram, false);
  assert.strictEqual(json.providers.otp, true);
});

// --------------------------------------------------------------------------- 1b. Apple start

await withServer(
  { apple: { clientId: 'ng.buychat.signin', teamId: 'T1', keyId: 'K1', privateKey: 'pem' } },
  async (base) => {
    const { status, json } = await req(base, 'POST', '/auth/apple/start', {
      body: { redirectUri: 'https://app.example/auth/apple/callback' },
    });
    assert.strictEqual(status, 200);
    const params = new URL(json.authorizeUrl).searchParams;
    assert.strictEqual(params.get('client_id'), 'ng.buychat.signin');
    assert.strictEqual(params.get('response_mode'), 'form_post');
    assert.strictEqual(params.get('state'), json.state);
  },
);

// --------------------------------------------------------------------------- 2. OAuth start

await withServer({ google: { clientId: 'cid', clientSecret: 'csec' } }, async (base) => {
  const { status, json } = await req(base, 'POST', '/auth/oauth/start', {
    body: { redirectUri: 'https://app.example/cb' },
  });
  assert.strictEqual(status, 200);
  assert.ok(json.authorizeUrl.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  const params = new URL(json.authorizeUrl).searchParams;
  assert.strictEqual(params.get('client_id'), 'cid');
  assert.strictEqual(params.get('response_type'), 'code');
  assert.strictEqual(params.get('code_challenge_method'), 'S256');
  assert.ok(params.get('code_challenge'));
  assert.ok(params.get('state'));
  assert.strictEqual(params.get('redirect_uri'), 'https://app.example/cb');
});

// OAuth start without credentials -> 503.
await withServer({}, async (base) => {
  const { status } = await req(base, 'POST', '/auth/oauth/start', { body: {} });
  assert.strictEqual(status, 503);
});

// --------------------------------------------------------------------------- 3. OAuth callback: state is single-use (replay-safe)

await withServer({ google: { clientId: 'cid', clientSecret: 'csec' } }, async (base) => {
  const { json: start } = await req(base, 'POST', '/auth/oauth/start', { body: {} });
  const state = start.state;
  // Unknown state -> 400.
  const bad = await req(base, 'GET', `/auth/oauth/callback?code=x&state=nope`);
  assert.strictEqual(bad.status, 400);
  // Missing params -> 400.
  const missing = await req(base, 'GET', '/auth/oauth/callback?code=x');
  assert.strictEqual(missing.status, 400);
  // Valid state is consumed; a replay of the same state is rejected without hitting Google.
  // (We can't complete the exchange offline, but the state store is what we assert here.)
  const store = createStore();
  store.putOauthState('s1', { codeVerifier: 'v', redirectUri: 'r' });
  assert.ok(store.takeOauthState('s1'));
  assert.strictEqual(store.takeOauthState('s1'), null); // second use -> null
  void state;
});

// --------------------------------------------------------------------------- 4. Telegram verify

const BOT = '123456:ABC-DEF1234ghijkl';

await withServer({ telegram: { botToken: BOT } }, async (base) => {
  const fields = {
    id: '900000001',
    first_name: 'Ada',
    auth_date: String(Math.floor(Date.now() / 1000)),
  };
  const good = await req(base, 'POST', '/auth/telegram/verify', {
    body: signedTelegramPayload(BOT, fields),
  });
  assert.strictEqual(good.status, 200);
  assert.ok(good.json.session.token);
  assert.strictEqual(good.json.user.id, '900000001');

  // Tampered payload (field changed, hash NOT recomputed) -> 401.
  const tampered = await req(base, 'POST', '/auth/telegram/verify', {
    body: { ...signedTelegramPayload(BOT, fields), first_name: 'Eve' },
  });
  assert.strictEqual(tampered.status, 401);

  // Sanity: the same payload verifies against the primitive directly.
  const user = verifyTelegramLogin(signedTelegramPayload(BOT, fields), BOT);
  assert.strictEqual(user.id, '900000001');
});

// Telegram without bot token -> 503.
await withServer({}, async (base) => {
  const { status } = await req(base, 'POST', '/auth/telegram/verify', { body: { hash: 'x' } });
  assert.strictEqual(status, 503);
});

// --------------------------------------------------------------------------- 5. OTP request + verify

const delivered = [];

await withServer(
  {
    deliver: async ({ channel, destination, code }) => {
      delivered.push({ channel, destination, code });
    },
  },
  async (base) => {
    // Request an email OTP.
    const r1 = await req(base, 'POST', '/auth/otp/request', {
      body: { channel: 'email', destination: 'ada@example.com' },
    });
    assert.strictEqual(r1.status, 200);
    assert.ok(r1.json.challengeId);
    assert.strictEqual(delivered.length, 1);
    assert.strictEqual(delivered[0].channel, 'email');
    assert.match(delivered[0].code, /^\d{6}$/);

    // Wrong code -> 401.
    const wrong = await req(base, 'POST', '/auth/otp/verify', {
      body: { challengeId: r1.json.challengeId, code: '000000' },
    });
    // Note: challenge is consumed on first verify attempt only if valid; wrong code keeps it?
    // Our server deletes the challenge on take — so a wrong code burns it. Assert 401.
    assert.strictEqual(wrong.status, 401);

    // Fresh request, correct code -> session.
    const r2 = await req(base, 'POST', '/auth/otp/request', {
      body: { channel: 'phone', destination: '+2348012345678' },
    });
    assert.strictEqual(r2.status, 200);
    const code = delivered[delivered.length - 1].code;
    const ok = await req(base, 'POST', '/auth/otp/verify', {
      body: { challengeId: r2.json.challengeId, code },
    });
    assert.strictEqual(ok.status, 200);
    assert.ok(ok.json.session.token);
    assert.ok(ok.json.session.expiresAt);

    // Challenge is single-use: replay -> 400.
    const replay = await req(base, 'POST', '/auth/otp/verify', {
      body: { challengeId: r2.json.challengeId, code },
    });
    assert.strictEqual(replay.status, 400);

    // Invalid channel -> 400.
    const badChannel = await req(base, 'POST', '/auth/otp/request', {
      body: { channel: 'carrier-pigeon', destination: 'x' },
    });
    assert.strictEqual(badChannel.status, 400);
  },
);

// --------------------------------------------------------------------------- 5b. Phone/email normalization

{
  const deliveredNorm = [];
  await withServer(
    {
      deliver: async ({ channel, destination, code }) => {
        deliveredNorm.push({ channel, destination, code });
      },
    },
    async (base) => {
      // Human-formatted local Nigerian number -> canonical E.164 + Termii-safe destination.
      const local = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'phone', destination: '0803 123 4567' },
      });
      assert.strictEqual(local.status, 200);
      assert.strictEqual(local.json.destination, '+2348031234567');
      assert.strictEqual(deliveredNorm.at(-1).destination, '+2348031234567');

      // Punctuation + country code.
      const intl = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'phone', destination: '(+234) 803-123-4567' },
      });
      assert.strictEqual(intl.status, 200);
      assert.strictEqual(intl.json.destination, '+2348031234567');

      // Invalid phone is rejected before sending.
      const before = deliveredNorm.length;
      const bad = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'phone', destination: '123' },
      });
      assert.strictEqual(bad.status, 400);
      assert.match(bad.json.error, /valid phone/);
      assert.strictEqual(deliveredNorm.length, before);

      // Email is trimmed + lowercased and validated.
      const badEmail = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'email', destination: 'not-an-email' },
      });
      assert.strictEqual(badEmail.status, 400);
      const email = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'email', destination: '  Ada@Example.COM ' },
      });
      assert.strictEqual(email.status, 200);
      assert.strictEqual(email.json.destination, 'ada@example.com');
    },
  );

  // Provider failure surfaces as 502 (never claims the code was sent).
  await withServer(
    {
      deliver: async () => {
        throw new Error('Termii rejected the message (HTTP 400)');
      },
    },
    async (base) => {
      const failed = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'phone', destination: '+2348031234567' },
      });
      assert.strictEqual(failed.status, 502);
      assert.match(failed.json.error, /delivery failed.*Termii/);
    },
  );
}

// --------------------------------------------------------------------------- 6. OTP rate limits

await withServer(
  { deliver: async () => {} },
  async (base) => {
    // Per-destination: 3 per 10 min window.
    for (let i = 0; i < 3; i++) {
      const r = await req(base, 'POST', '/auth/otp/request', {
        body: { channel: 'email', destination: 'limited@example.com' },
      });
      assert.strictEqual(r.status, 200, `request ${i + 1} should succeed`);
    }
    const fourth = await req(base, 'POST', '/auth/otp/request', {
      body: { channel: 'email', destination: 'limited@example.com' },
    });
    assert.strictEqual(fourth.status, 429);
    // A different destination is unaffected.
    const other = await req(base, 'POST', '/auth/otp/request', {
      body: { channel: 'email', destination: 'other@example.com' },
    });
    assert.strictEqual(other.status, 200);
  },
);

// --------------------------------------------------------------------------- 7. Session lifecycle

await withServer({}, async (base) => {
  const store = createStore();
  const { token } = store.issueSession({ method: 'test', sub: 'abc' });

  // No token -> 401.
  const none = await req(base, 'GET', '/auth/session');
  assert.strictEqual(none.status, 401);

  // Bad token -> 401.
  const bad = await req(base, 'GET', '/auth/session', {
    headers: { authorization: 'Bearer nope' },
  });
  assert.strictEqual(bad.status, 401);

  // Server-issued session (via Telegram) -> introspect -> logout -> 401.
  const BOT2 = 'tok';
  const server = createAuthServer({ telegram: { botToken: BOT2 } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base2 = `http://127.0.0.1:${server.address().port}`;
  const fields = { id: '1', auth_date: String(Math.floor(Date.now() / 1000)) };
  const login = await req(base2, 'POST', '/auth/telegram/verify', {
    body: signedTelegramPayload(BOT2, fields),
  });
  assert.strictEqual(login.status, 200);
  const sessionToken = login.json.session.token;

  const me = await req(base2, 'GET', '/auth/session', {
    headers: { authorization: `Bearer ${sessionToken}` },
  });
  assert.strictEqual(me.status, 200);
  assert.strictEqual(me.json.identity.method, 'telegram');

  const out = await req(base2, 'POST', '/auth/logout', {
    headers: { authorization: `Bearer ${sessionToken}` },
  });
  assert.strictEqual(out.status, 200);
  assert.strictEqual(out.json.revoked, true);

  const after = await req(base2, 'GET', '/auth/session', {
    headers: { authorization: `Bearer ${sessionToken}` },
  });
  assert.strictEqual(after.status, 401);
  await new Promise((r) => server.close(r));
  void token;
});

// --------------------------------------------------------------------------- 8. Store unit checks (replay nonce, rate limit, TTL)

{
  let t = 1_000_000;
  const store = createStore({ now: () => t, ttlMs: 1000 });

  // Replay nonce: seen once, then rejected.
  assert.strictEqual(store.nonceSeen('n1'), false);
  assert.strictEqual(store.nonceSeen('n1'), true);
  t += 6 * 60 * 1000; // nonce cache TTL (5 min) elapsed
  assert.strictEqual(store.nonceSeen('n1'), false);

  // Rate limit: fixed window.
  const rl = { max: 2, windowMs: 1000 };
  assert.strictEqual(store.rateLimit('k', rl).ok, true);
  assert.strictEqual(store.rateLimit('k', rl).ok, true);
  assert.strictEqual(store.rateLimit('k', rl).ok, false);
  t += 1001;
  assert.strictEqual(store.rateLimit('k', rl).ok, true);

  // Session TTL.
  const { token } = store.issueSession({ method: 'x' });
  assert.ok(store.getSession(token));
  t += 1001;
  assert.strictEqual(store.getSession(token), null);
}

console.log(
  'auth-http: OK (health + OAuth start/state-replay + Telegram verify + OTP request/verify/rate-limit/single-use + session lifecycle + store units)',
);
