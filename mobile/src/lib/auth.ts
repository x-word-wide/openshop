// Sign-in client for the OpenShop auth server (same endpoints as web/lib/auth.ts).
// Base URL defaults to the deployed site; EXPO_PUBLIC_AUTH_URL overrides for local dev.

import { Linking } from "react-native";
import { AUTH_URL as DEFAULT_AUTH_URL } from "../contracts";

const AUTH_URL = process.env.EXPO_PUBLIC_AUTH_URL || DEFAULT_AUTH_URL;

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

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${AUTH_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(json?.error ?? `Request failed (${res.status})`);
  return json as T;
}

export async function probeAuth(): Promise<AuthProviders | null> {
  try {
    const res = await fetch(`${AUTH_URL}/healthz`);
    if (!res.ok) return null;
    const json = (await res.json()) as { providers?: AuthProviders };
    return json.providers ?? null;
  } catch {
    return null;
  }
}

export function requestOtp(
  channel: "email" | "phone",
  destination: string,
): Promise<{ challengeId: string; expiresInMs: number; destination?: string }> {
  return post("/auth/otp/request", { channel, destination });
}

export function verifyOtp(challengeId: string, code: string): Promise<{ session: AuthSession }> {
  return post("/auth/otp/verify", { challengeId, code });
}

/// Google / Apple use browser OAuth. The auth server redirects to the web app
/// with the session; opening the browser keeps the flow identical to web.
export async function startSocialSignIn(provider: "google" | "apple"): Promise<void> {
  const path = provider === "google" ? "/auth/oauth/start" : "/auth/apple/start";
  const { authorizeUrl } = await post<{ authorizeUrl: string }>(path, {});
  await Linking.openURL(authorizeUrl);
}
