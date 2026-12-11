"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Icon,
  Fingerprint,
  GoogleLogo,
  PaperPlaneTilt,
  EnvelopeSimple,
  DeviceMobile,
  Wallet,
  BoundingBox,
} from "@phosphor-icons/react";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Field } from "@/components/ui/Input";
import {
  probeAuth,
  startGoogleSignIn,
  verifyTelegram,
  requestOtp,
  verifyOtp,
  storeSession,
  type AuthProviders,
} from "@/lib/auth";

/// Telegram Login Widget bot username (public, e.g. "OpenShopBot"). When unset the
/// Telegram button is marked "soon — not configured".
const TELEGRAM_BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT ?? "";

/// Sign-in / onboarding (UI §3.2): arrive with anything. Six familiar methods, no
/// password field, no seed phrase. Each method opens the same Smart Account — the login
/// is a key to the account, not the account itself.
///
/// Wiring: wallet → RainbowKit (always available). Google / Telegram / email / phone →
/// the auth server (`services/auth/http.mjs`, NEXT_PUBLIC_AUTH_URL). Methods whose
/// provider is not configured on the server are shown but marked "soon" instead of being
/// dead buttons; if the auth server is unreachable everything non-wallet shows an
/// offline notice. Passkey smart-account sign-in awaits the factory + bundler deployment
/// (deploy gate #1 — see docs/GAPS.md).
export default function SignInModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { openConnectModal } = useConnectModal();
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [probing, setProbing] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // OTP flow state (email + phone share one form).
  const [otpChannel, setOtpChannel] = useState<"email" | "phone" | null>(null);
  const [destination, setDestination] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");

  // Probe the auth server whenever the modal opens.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setProbing(true);
    probeAuth().then((p) => {
      if (!cancelled) {
        setProviders(p);
        setProbing(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const resetOtp = useCallback(() => {
    setOtpChannel(null);
    setDestination("");
    setChallengeId(null);
    setCode("");
    setError(null);
  }, []);

  const run = useCallback(
    async (id: string, fn: () => Promise<void>) => {
      setBusy(id);
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : "sign-in failed");
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const onGoogle = () =>
    run("google", async () => {
      await startGoogleSignIn(); // navigates away on success
    });

  // Telegram Login Widget callback (global — the widget script calls it by name).
  const telegramWidgetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (window as unknown as Record<string, unknown>).onOpenShopTelegramAuth = async (
      user: Record<string, unknown>,
    ) => {
      try {
        const session = await verifyTelegram(user);
        storeSession(session);
        onClose();
      } catch (e) {
        setError(e instanceof Error ? e.message : "telegram sign-in failed");
      }
    };
    return () => {
      delete (window as unknown as Record<string, unknown>).onOpenShopTelegramAuth;
    };
  }, [onClose]);

  // Inject the Telegram widget script when the Telegram method is visible + configured.
  useEffect(() => {
    if (!open || !providers?.telegram || !TELEGRAM_BOT) return;
    const el = telegramWidgetRef.current;
    if (!el || el.childElementCount > 0) return;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.setAttribute("data-telegram-login", TELEGRAM_BOT);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-usercallback", "onOpenShopTelegramAuth");
    el.appendChild(script);
  }, [open, providers, TELEGRAM_BOT]);

  const onOtpRequest = (channel: "email" | "phone") =>
    run(`otp-${channel}`, async () => {
      const dest = destination.trim();
      if (!dest) throw new Error("enter your email or phone number");
      const res = await requestOtp(channel, dest);
      setOtpChannel(channel);
      setChallengeId(res.challengeId);
    });

  const onOtpVerify = () =>
    run("otp-verify", async () => {
      if (!challengeId) throw new Error("request a code first");
      const session = await verifyOtp(challengeId, code.trim());
      storeSession(session);
      onClose();
    });

  const methods: {
    id: string;
    label: string;
    icon: Icon;
    wired: boolean;
    note?: string;
    onClick?: () => void;
  }[] = [
    {
      id: "passkey",
      label: "Passkey",
      icon: Fingerprint,
      wired: false,
      note: "soon — needs account factory + bundler",
    },
    {
      id: "google",
      label: "Google",
      icon: GoogleLogo,
      wired: providers?.google ?? false,
      note: providers && !providers.google ? "soon — not configured" : undefined,
      onClick: onGoogle,
    },
    {
      id: "telegram",
      label: "Telegram",
      icon: PaperPlaneTilt,
      wired: providers?.telegram ?? false,
      note: providers && !providers.telegram ? "soon — not configured" : undefined,
    },
    {
      id: "email",
      label: "Email",
      icon: EnvelopeSimple,
      wired: providers?.otp ?? false,
      note: providers && !providers.otp ? "soon — not configured" : undefined,
      onClick: () => {
        resetOtp();
        setOtpChannel("email");
      },
    },
    {
      id: "phone",
      label: "Phone",
      icon: DeviceMobile,
      wired: providers?.otp ?? false,
      note: providers && !providers.otp ? "soon — not configured" : undefined,
      onClick: () => {
        resetOtp();
        setOtpChannel("phone");
      },
    },
    {
      id: "wallet",
      label: "Wallet",
      icon: Wallet,
      wired: true,
      note: "ready",
      onClick: () => {
        onClose();
        openConnectModal?.();
      },
    },
  ];

  const serverOffline = !probing && providers === null;

  return (
    <Modal open={open} onClose={onClose} title="">
      <div className="flex flex-col items-center text-center">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-accent-ink">
          <BoundingBox size={24} weight="bold" />
        </span>
        <h2 className="mt-3 text-lg font-semibold tracking-tight">OpenShop</h2>
        <p className="mt-1 text-sm text-ink-2">Continue with</p>
      </div>

      {serverOffline && (
        <p className="mt-3 rounded-lg border border-line bg-surface-2 px-3 py-2 text-center text-xs text-ink-2">
          Auth server offline — wallet sign-in still works. Start it with{" "}
          <span className="font-mono">npm run auth:http</span> (services/).
        </p>
      )}

      <div className="mt-4 grid grid-cols-1 gap-2">
        {methods.map((m) => {
          const Icon = m.icon;
          // Telegram: when configured, render the official Login Widget (it renders its
          // own button and calls back via onOpenShopTelegramAuth) instead of a stub.
          if (m.id === "telegram" && m.wired && TELEGRAM_BOT) {
            return (
              <div
                key={m.id}
                ref={telegramWidgetRef}
                className="flex h-11 items-center justify-center rounded-lg border border-line bg-surface px-4"
              />
            );
          }
          const disabled = !m.wired || busy !== null;
          return (
            <button
              key={m.id}
              disabled={disabled}
              onClick={m.onClick}
              className="flex h-11 items-center gap-3 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Icon size={18} weight="duotone" />
              {m.label}
              {m.note && (
                <span className="ml-auto text-xs font-normal text-ink-2">{m.note}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* OTP flow (email / phone) */}
      {otpChannel && (
        <div className="mt-4 rounded-lg border border-line bg-surface-2 p-3">
          {!challengeId ? (
            <Field
              label={otpChannel === "email" ? "Email address" : "Phone number"}
            >
              <Input
                type={otpChannel === "email" ? "email" : "tel"}
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder={
                  otpChannel === "email" ? "you@example.com" : "+234…"
                }
                autoComplete="off"
              />
            </Field>
          ) : (
            <Field label={`Code sent — enter the 6-digit code`}>
              <Input
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
                autoComplete="one-time-code"
              />
            </Field>
          )}
          <div className="mt-2 flex gap-2">
            {!challengeId ? (
              <Button
                size="sm"
                disabled={busy !== null || !destination.trim()}
                onClick={() => onOtpRequest(otpChannel)}
              >
                {busy === `otp-${otpChannel}` ? "Sending…" : "Send code"}
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={busy !== null || code.length !== 6}
                onClick={onOtpVerify}
              >
                {busy === "otp-verify" ? "Verifying…" : "Verify"}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={resetOtp}>
              Back
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p className="mt-3 text-center text-xs text-negative">{error}</p>
      )}

      <p className="mt-3 text-center text-xs text-ink-2">
        No seed phrase. No custody by us. Your login is a key to your account, not the
        account itself.
      </p>

      <div className="mt-4 border-t border-line pt-3">
        <div className="flex items-center justify-center gap-2 text-xs text-ink-2">
          <Step n={1} label="Sign in" />
          <span className="text-line">→</span>
          <Step n={2} label="KYC" />
          <span className="text-line">→</span>
          <Step n={3} label="Anchor wallet" />
        </div>
      </div>

      <button
        onClick={onClose}
        className="mt-3 w-full text-center text-sm font-medium text-ink-2 hover:text-ink"
      >
        Guest browse
      </button>
    </Modal>
  );
}

function Step({ n, label }: { n: number; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="grid h-5 w-5 place-items-center rounded-full bg-surface-2 text-[11px] font-medium">
        {n}
      </span>
      {label}
    </span>
  );
}
