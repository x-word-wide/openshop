// OpenShop social sign-in client (build plan §4.1).
//
// Talks to the auth server (`services/auth/http.mjs`, run with `npm run auth:http` in
// services/). Every method verifies an external identity and returns an opaque session
// token - a key to the Smart Account, not the account itself. Binding that identity to an
// account session key (via PolicyAdapter) is the account SDK's job and depends on a
// deployed factory + bundler (deploy gate #1, see docs/GAPS.md).
//
// Configure with NEXT_PUBLIC_AUTH_URL (default http://localhost:3012).

export const AUTH_URL =
  process.env.NEXT_PUBLIC_AUTH_URL ?? "http://localhost:3012";

export type AuthProviders = {
  google: boolean;
  apple: boolean;
  telegram: boolean;
  otp: boolean;
};

export type AuthSession = {
  token: string;
  expiresAt: number;
};

const SESSION_KEY = "openshop.auth.session";

/// Probe the auth server for which providers are configured. Returns null when the
/// server is unreachable (offline / not deployed) - the UI then shows a clear
/// "auth server offline" state instead of dead buttons.
export async function probeAuth(): Promise<AuthProviders | null> {
  try {
    const res = await fetch(`${AUTH_URL}/healthz`, { cache: "no-store" });
    if (!res.ok) return null;
    const json = (await res.json()) as { providers?: AuthProviders };
    return json.providers ?? null;
  } catch {
    return null;
  }
}

/// Google: ask the server for a PKCE authorization URL and navigate to it. The server
/// stores the code_verifier against a single-use `state`; the callback redirects back to
/// the web app with `?auth=google&session=…` (handled by consumeAuthRedirect).
export async function startGoogleSignIn(): Promise<void> {
  const res = await fetch(`${AUTH_URL}/auth/oauth/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `oauth start failed (${res.status})`);
  }
  const { authorizeUrl } = (await res.json()) as { authorizeUrl: string };
  window.location.assign(authorizeUrl);
}

/// Apple: ask the server for an authorization URL and navigate to it. Apple posts
/// the signed identity token back to /auth/apple/callback, which redirects here with
/// `?auth=apple&session=…` (handled by consumeAuthRedirect).
export async function startAppleSignIn(): Promise<void> {
  const res = await fetch(`${AUTH_URL}/auth/apple/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? `apple sign-in failed (${res.status})`);
  }
  const { authorizeUrl } = (await res.json()) as { authorizeUrl: string };
  window.location.assign(authorizeUrl);
}

/// Telegram Login Widget callback: POST the widget's authData for HMAC verification.
export async function verifyTelegram(authData: Record<string, unknown>): Promise<AuthSession> {
  const res = await fetch(`${AUTH_URL}/auth/telegram/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(authData),
  });
  const json = (await res.json().catch(() => null)) as
    | { session?: AuthSession; error?: string }
    | null;
  if (!res.ok || !json?.session) {
    throw new Error(json?.error ?? `telegram verify failed (${res.status})`);
  }
  return json.session;
}

/// Email/phone OTP: request a code (delivered out-of-band by the server's provider).
export async function requestOtp(
  channel: "email" | "phone",
  destination: string,
): Promise<{ challengeId: string; expiresInMs: number; destination?: string }> {
  const res = await fetch(`${AUTH_URL}/auth/otp/request`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ channel, destination }),
  });
  const json = (await res.json().catch(() => null)) as
    | { challengeId?: string; expiresInMs?: number; destination?: string; error?: string }
    | null;
  if (!res.ok || !json?.challengeId) {
    throw new Error(json?.error ?? `otp request failed (${res.status})`);
  }
  return {
    challengeId: json.challengeId,
    expiresInMs: json.expiresInMs ?? 600_000,
    destination: json.destination,
  };
}

/// Verify an OTP code. Challenges are single-use server-side.
export async function verifyOtp(challengeId: string, code: string): Promise<AuthSession> {
  const res = await fetch(`${AUTH_URL}/auth/otp/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ challengeId, code }),
  });
  const json = (await res.json().catch(() => null)) as
    | { session?: AuthSession; error?: string }
    | null;
  if (!res.ok || !json?.session) {
    throw new Error(json?.error ?? `otp verify failed (${res.status})`);
  }
  return json.session;
}

/// Store the session token for the current tab. (Production should move to an httpOnly
/// cookie set by the server; sessionStorage keeps the token out of URLs and localStorage.)
export function storeSession(session: AuthSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    /* private mode / SSR */
  }
}

export function getSession(): AuthSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const session = JSON.parse(raw) as AuthSession;
    if (!session?.token) return null;
    if (session.expiresAt && Date.now() > session.expiresAt) {
      sessionStorage.removeItem(SESSION_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* noop */
  }
}

/// Consume a `?auth=…&session=…` redirect from the auth server (OAuth callback lands
/// here). Returns the session when one was present, and strips the query params.
export function consumeAuthRedirect(): AuthSession | null {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const sessionParam = url.searchParams.get("session");
  if (!sessionParam) return null;
  const session: AuthSession = { token: sessionParam, expiresAt: 0 };
  storeSession(session);
  url.searchParams.delete("session");
  url.searchParams.delete("auth");
  window.history.replaceState({}, "", url.toString());
  return session;
}
