"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Icon,
  AppleLogo,
  GoogleLogo,
  PaperPlaneTilt,
  EnvelopeSimple,
  DeviceMobile,
  Wallet,
  BoundingBox,
  CaretDown,
  CheckCircle,
  ShieldCheck,
} from "@phosphor-icons/react";
import { useAccount, useConnect, useSignMessage } from "wagmi";
import { toast } from "sonner";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Field } from "@/components/ui/Input";
import {
  probeAuth,
  startGoogleSignIn,
  startAppleSignIn,
  verifyTelegram,
  requestOtp,
  verifyOtp,
  storeSession,
  getSession,
  type AuthProviders,
} from "@/lib/auth";
import { normalizePhone } from "@/lib/phone";
import {
  restoreMe,
  restoreChallenge,
  claimRestore,
  persistRestoredProfile,
  type RestoredProfile,
} from "@/lib/restore";

/// Telegram Login Widget bot username (public, e.g. "OpenShopBot"). When unset the
/// Telegram button is marked "Not configured yet".
const TELEGRAM_BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT ?? "";

function walletErrorMessage(error: unknown): string {
  const err = error as {
    name?: string;
    code?: number;
    shortMessage?: string;
    message?: string;
  } | null;
  if (err?.code === 4001 || err?.name === "UserRejectedRequestError") {
    return "Request cancelled in your wallet.";
  }
  if (
    err?.name === "ProviderNotFoundError" ||
    /provider.*not.*found|no.*provider/i.test(err?.message ?? "")
  ) {
    return "No browser wallet was detected. Install MetaMask or choose another wallet below.";
  }
  if (err?.shortMessage) return err.shortMessage;
  if (err?.message) return err.message.split("\n")[0];
  return "Could not connect wallet.";
}

/// Sign-in / onboarding (UI §3.2): arrive with anything. Six familiar methods, no
/// password field, no seed phrase. Each method opens the same Smart Account - the login
/// is a key to the account, not the account itself.
export default function SignInModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { address, isConnected } = useAccount();
  const { connectAsync, connectors } = useConnect();
  const { signMessageAsync } = useSignMessage();
  const [showMoreWallets, setShowMoreWallets] = useState(false);
  const [hasInjectedProvider, setHasInjectedProvider] = useState(false);

  useEffect(() => {
    setHasInjectedProvider(
      typeof window !== "undefined" &&
        Boolean((window as unknown as { ethereum?: unknown }).ethereum),
    );
  }, []);

  // EIP-6963 discovery adds MetaMask as its own connector (`io.metamask`); the
  // generic injected connector is the fallback for legacy `window.ethereum`.
  const metaMaskConnector = connectors.find(
    (c) =>
      c.id === "metaMask" ||
      c.id === "io.metamask" ||
      /metamask/i.test(c.name) ||
      (Array.isArray(c.rdns) ? c.rdns.includes("io.metamask") : c.rdns === "io.metamask"),
  );
  const injectedConnector = connectors.find((c) => c.id === "injected");
  const primaryWalletConnector = metaMaskConnector ?? injectedConnector;
  // One row per distinct wallet; never duplicate MetaMask or the generic injected row.
  const otherWallets = Array.from(
    new Map(
      connectors
        .filter((c) => c !== primaryWalletConnector && c !== injectedConnector)
        .map((c) => [c.name.replace(/\s*Wallet$/i, ""), c]),
    ).values(),
  );

  const onConnectWallet = (connector: (typeof connectors)[number]) =>
    run(`wallet-${connector.id}`, async () => {
      try {
        await connectAsync({ connector });
        toast.success("Wallet connected");
        // Keep the sheet open only when a verified phone profile is waiting to be
        // linked to this newly connected wallet (auto-claim runs on the next render).
        if (restoreCard?.kind !== "available") onClose();
      } catch (e) {
        throw new Error(walletErrorMessage(e));
      }
    });
  const [providers, setProviders] = useState<AuthProviders | null>(null);
  const [probing, setProbing] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // OTP flow state (email + phone share one form).
  const [otpChannel, setOtpChannel] = useState<"email" | "phone" | null>(null);
  const [destination, setDestination] = useState("");
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);

  // BuyChat recovery card: shown after phone OTP when the number has a legacy
  // profile (available to link / already bound / suspended / bound elsewhere).
  const [restoreCard, setRestoreCard] = useState<{
    kind: "available" | "bound" | "suspended" | "claimedElsewhere";
    profile: RestoredProfile;
  } | null>(null);

  const applyRestoreMe = useCallback(
    (me: Awaited<ReturnType<typeof restoreMe>>) => {
      if (!me.found || !me.profile) {
        setRestoreCard(null);
        return false;
      }
      if (me.suspended) {
        setRestoreCard({ kind: "suspended", profile: me.profile });
        return true;
      }
      if (me.bound && me.boundToYou === true) {
        persistRestoredProfile(me.profile);
        setRestoreCard({ kind: "bound", profile: me.profile });
        return true;
      }
      if (me.bound) {
        setRestoreCard({ kind: "claimedElsewhere", profile: me.profile });
        return true;
      }
      setRestoreCard({ kind: "available", profile: me.profile });
      return true;
    },
    [],
  );

  // On open (and when the connected wallet changes), resume recovery state
  // from the stored phone session - e.g. after connecting a wallet mid-flow.
  useEffect(() => {
    if (!open) return;
    const s = getSession();
    if (!s) return;
    let cancelled = false;
    restoreMe(s.token, address ?? undefined)
      .then((me) => {
        if (!cancelled) applyRestoreMe(me);
      })
      .catch(() => {
        /* restore offline - sign-in still works */
      });
    return () => {
      cancelled = true;
    };
  }, [open, address, applyRestoreMe]);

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
    setSentTo(null);
    setError(null);
    setRestoreCard(null);
  }, []);

  // Clear the OTP flow whenever the dialog closes so reopening starts clean.
  useEffect(() => {
    if (!open) resetOtp();
  }, [open, resetOtp]);

  const run = useCallback(
    async (id: string, fn: () => Promise<void>) => {
      setBusy(id);
      setError(null);
      try {
        await fn();
      } catch (e) {
        const message = e instanceof Error ? e.message : "sign-in failed";
        setError(message);
        toast.error(message);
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

  const onApple = () =>
    run("apple", async () => {
      await startAppleSignIn(); // navigates away on success
    });

  const onUnavailable = (label: string) =>
    toast.error(`${label} sign-in isn’t set up on this server yet.`);

  // Telegram Login Widget callback (global - the widget script calls it by name).
  const telegramWidgetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (window as unknown as Record<string, unknown>).onOpenShopTelegramAuth = async (
      user: Record<string, unknown>,
    ) => {
      try {
        const session = await verifyTelegram(user);
        storeSession(session);
        toast.success("Signed in with Telegram");
        onClose();
      } catch (e) {
        const message = e instanceof Error ? e.message : "telegram sign-in failed";
        setError(message);
        toast.error(message);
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
  }, [open, providers]);

  const onOtpRequest = (channel: "email" | "phone") =>
    run(`otp-${channel}`, async () => {
      const raw = destination.trim();
      if (!raw) throw new Error("enter your email or phone number");
      let dest: string;
      if (channel === "email") {
        dest = raw.toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dest)) {
          throw new Error("enter a valid email address");
        }
      } else {
        const normalized = normalizePhone(raw);
        if (!normalized) {
          throw new Error("Enter a valid phone number, e.g. 0803 123 4567 or +234 803 123 4567");
        }
        dest = normalized;
      }
      const res = await requestOtp(channel, dest);
      const confirmedTo = res.destination ?? dest;
      setOtpChannel(channel);
      setChallengeId(res.challengeId);
      setSentTo(confirmedTo);
      setDestination(confirmedTo);
      toast.success(`Code sent to ${confirmedTo}`);
    });

  const onOtpVerify = () =>
    run("otp-verify", async () => {
      if (!challengeId) throw new Error("request a code first");
      if (code.length !== 6) throw new Error("enter the 6-digit code");
      const session = await verifyOtp(challengeId, code.trim());
      storeSession(session);
      // Returning BuyChat user? Keep the modal open for the restore step
      // instead of closing - the profile card offers the wallet link.
      if (otpChannel === "phone") {
        const me = await restoreMe(session.token, address ?? undefined).catch(() => null);
        if (me && applyRestoreMe(me)) {
          // Phone verified + wallet already connected: connect immediately -
          // sign the challenge and bind, no extra clicks.
          if (address && me.found && !me.bound) {
            const ch = await restoreChallenge(session.token, address);
            if (!("alreadyBound" in ch)) {
              const signature = await signMessageAsync({ message: ch.message });
              const res = await claimRestore(session.token, ch.nonce, signature);
              persistRestoredProfile(res.profile);
              setRestoreCard({ kind: "bound", profile: res.profile });
              toast.success(`Connected as @${res.profile.username ?? res.profile.displayName ?? "BuyChat"} is now linked to your wallet`);
              return;
            }
          }
          toast.success(
            me.bound && me.boundToYou
              ? "Welcome back, your BuyChat profile is linked to this wallet."
              : "We found your BuyChat profile",
          );
          return;
        }
      }
      toast.success("Signed in");
      onClose();
    });

  // When a wallet connects while a phone-verified "available" profile waits,
  // claim automatically - sign + bind, nothing else for the user to do.
  const onClaimRestoreRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!open || !address) return;
    if (restoreCard?.kind !== "available") return;
    onClaimRestoreRef.current();
    setRestoreCard((c) => c);
  }, [open, address, restoreCard?.kind]);

  const onClaimRestore = () =>
    run("restore-claim", async () => {
      const s = getSession();
      if (!s) throw new Error("verify your phone number first");
      if (!address) throw new Error("sign in first");
      const ch = await restoreChallenge(s.token, address);
      if ("alreadyBound" in ch) {
        persistRestoredProfile(ch.profile);
        setRestoreCard({ kind: "bound", profile: ch.profile });
        return;
      }
      const signature = await signMessageAsync({ message: ch.message });
      const res = await claimRestore(s.token, ch.nonce, signature);
      persistRestoredProfile(res.profile);
      setRestoreCard({ kind: "bound", profile: res.profile });
      toast.success(
        `Welcome back${res.profile.displayName ? `, ${res.profile.displayName.split(" ")[0]}` : ""}. Your BuyChat profile is restored.`,
      );
    });
  onClaimRestoreRef.current = onClaimRestore;

  const methods: {
    id: string;
    label: string;
    icon: Icon;
    wired: boolean;
    note?: string;
    onClick?: () => void;
  }[] = [
    {
      id: "google",
      label: "Google",
      icon: GoogleLogo,
      wired: providers?.google ?? false,
      note: providers && !providers.google ? "Not configured yet" : undefined,
      onClick: onGoogle,
    },
    {
      id: "apple",
      label: "Apple",
      icon: AppleLogo,
      wired: providers?.apple ?? false,
      note: providers && !providers.apple ? "Not configured yet" : undefined,
      onClick: onApple,
    },
    {
      id: "telegram",
      label: "Telegram",
      icon: PaperPlaneTilt,
      wired: providers?.telegram ?? false,
      note: providers && !providers.telegram ? "Not configured yet" : undefined,
    },
    {
      id: "email",
      label: "Email",
      icon: EnvelopeSimple,
      wired: providers?.otp ?? false,
      note: providers && !providers.otp ? "Not configured yet" : undefined,
      onClick: () => {
        if (!providers?.otp) return onUnavailable("Email");
        resetOtp();
        setOtpChannel("email");
      },
    },
    {
      id: "phone",
      label: "Phone",
      icon: DeviceMobile,
      wired: providers?.otp ?? false,
      note: providers && !providers.otp ? "Not configured yet" : undefined,
      onClick: () => {
        if (!providers?.otp) return onUnavailable("Phone");
        resetOtp();
        setOtpChannel("phone");
      },
    },
  ];

  const serverOffline = !probing && providers === null;

  return (
    <Modal open={open} onClose={onClose} title="Sign in to BuyChat" eyebrow="Welcome back" size="md">
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-gradient-to-br from-accent/10 via-surface to-gold/10 p-3.5">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-accent to-gold text-accent-ink shadow-[var(--glow-accent)]">
          <BoundingBox size={24} weight="bold" />
        </span>
        <div>
          <p className="text-sm font-semibold tracking-tight text-ink">Your account, your keys</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-2">
            No seed phrase, no password, and we never hold your money.
          </p>
        </div>
      </div>

      {serverOffline && (
        <p className="mt-3 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-warning">
          Sign-in server is offline. You can still use a wallet. Start it with{" "}
          <span className="font-mono">npm run auth:http</span> in{" "}
          <span className="font-mono">services/</span>.
        </p>
      )}

      <p className="mt-4 mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">
        Sign in with a wallet
      </p>

      {/* Featured: MetaMask directly - other wallets hide behind More. */}
      <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-accent/45 bg-accent/10 px-3 py-2 text-left text-sm font-medium text-ink transition-all hover:bg-accent/15">
        <button
          type="button"
          disabled={busy !== null || !primaryWalletConnector}
          onClick={() => primaryWalletConnector && onConnectWallet(primaryWalletConnector)}
          className="flex min-h-11 flex-1 items-center gap-2.5 disabled:cursor-not-allowed disabled:opacity-55"
        >
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-accent to-gold text-accent-ink">
            <Wallet size={17} weight="bold" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block leading-tight">
              {metaMaskConnector
                ? "Sign in with MetaMask"
                : hasInjectedProvider
                  ? "Sign in with browser wallet"
                  : "Sign in with MetaMask"}
            </span>
            <span className="mt-0.5 block text-[10px] font-normal leading-tight text-ink-2">
              {metaMaskConnector
                ? "Recommended"
                : hasInjectedProvider
                  ? "MetaMask, Rabby, or another extension"
                  : "Extension or WalletConnect below"}
            </span>
          </span>
          {metaMaskConnector && <CheckCircle size={15} weight="fill" className="shrink-0 text-positive" />}
        </button>
        {otherWallets.length > 0 && (
          <button
            type="button"
            aria-expanded={showMoreWallets}
            onClick={() => setShowMoreWallets((v) => !v)}
            className="flex shrink-0 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink-2 transition-colors hover:text-ink"
          >
            More <CaretDown size={13} className={showMoreWallets ? "rotate-180 transition-transform" : "transition-transform"} />
          </button>
        )}
      </div>

      {showMoreWallets && (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {otherWallets.map((connector) => (
            <button
              key={connector.id}
              type="button"
              disabled={busy !== null}
              onClick={() => onConnectWallet(connector)}
              className="flex min-h-11 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 py-2 text-left text-sm font-medium text-ink transition-all hover:border-accent/25 hover:bg-surface-2/60 disabled:cursor-not-allowed disabled:opacity-55"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2/80 text-ink-2">
                <Wallet size={17} weight="duotone" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block leading-tight">
                  Sign in with {connector.name.replace(/\s*Wallet$/i, "")}
                </span>
                <span className="mt-0.5 block truncate text-[10px] font-normal leading-tight text-ink-2">
                  Wallet option
                </span>
              </span>
              <CheckCircle size={15} weight="fill" className="shrink-0 text-positive" />
            </button>
          ))}
        </div>
      )}

      <div className="my-4 flex items-center gap-3 text-[11px] font-medium text-ink-2">
        <span className="h-px flex-1 bg-line" />
        <span>or another way</span>
        <span className="h-px flex-1 bg-line" />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {methods.map((m) => {
          const Icon = m.icon;
          // Telegram: when configured, render the official Login Widget (it renders its
          // own button and calls back via onOpenShopTelegramAuth) instead of a stub.
          if (m.id === "telegram" && m.wired && TELEGRAM_BOT) {
            return (
              <div
                key={m.id}
                ref={telegramWidgetRef}
                className="flex min-h-11 items-center justify-center rounded-xl border border-line bg-surface px-4"
              />
            );
          }
          const disabled = busy !== null;
          const active = otpChannel === m.id;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              onClick={() =>
                m.onClick
                  ? m.onClick()
                  : onUnavailable(m.label)
              }
              aria-pressed={active || undefined}
              className={`flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-55 ${
                active
                  ? "border-accent/45 bg-accent/10 text-ink"
                  : "border-line bg-surface text-ink hover:border-accent/25 hover:bg-surface-2/60"
              }`}
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2/80 text-ink-2">
                <Icon size={17} weight="duotone" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block leading-tight">{m.label}</span>
                {m.note && m.note !== "ready" && (
                  <span className="mt-0.5 block truncate text-[10px] font-normal leading-tight text-ink-2">
                    {m.note}
                  </span>
                )}
              </span>
              {m.wired && <CheckCircle size={15} weight="fill" className="shrink-0 text-positive" />}
            </button>
          );
        })}
      </div>

      {/* OTP flow (email / phone) */}
      {otpChannel && (
        <div className="mt-4 rounded-2xl border border-line bg-surface-2/55 p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-2">
              {otpChannel === "email" ? "Email code" : "Phone code"}
            </p>
            <span className="inline-flex items-center gap-1 text-[11px] text-ink-2">
              <ShieldCheck size={12} /> one-time code
            </span>
          </div>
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
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter" && destination.trim() && busy === null) {
                    onOtpRequest(otpChannel);
                  }
                }}
              />
            </Field>
          ) : (
            <Field label="Enter the 6-digit code">
              {sentTo && (
                <p className="-mt-1 mb-2 text-[11px] text-ink-2">
                  Sent to <span className="font-mono text-ink">{sentTo}</span>
                </p>
              )}
              <Input
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                placeholder="000000"
                autoComplete="one-time-code"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter" && code.length === 6 && busy === null) {
                    onOtpVerify();
                  }
                }}
              />
            </Field>
          )}
          <div className="mt-3 flex gap-2">
            {!challengeId ? (
              <Button
                size="sm"
                className="flex-1"
                disabled={busy !== null || !destination.trim()}
                onClick={() => onOtpRequest(otpChannel)}
              >
                {busy === `otp-${otpChannel}` ? "Sending…" : "Send code"}
              </Button>
            ) : (
              <Button
                size="sm"
                className="flex-1"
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

      {restoreCard && (
        <div className="mt-4 rounded-2xl border border-accent/35 bg-gradient-to-br from-accent/10 via-surface to-gold/10 p-4">
          <div className="flex items-center gap-3">
            {restoreCard.profile.photoUrl?.startsWith("http") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={restoreCard.profile.photoUrl}
                alt=""
                className="h-11 w-11 shrink-0 rounded-full border border-line object-cover"
              />
            ) : (
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-gold text-base font-bold text-accent-ink">
                {(restoreCard.profile.displayName ?? restoreCard.profile.username ?? "B").charAt(0).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-sm font-semibold tracking-tight text-ink">
                {restoreCard.kind === "bound"
                  ? "Profile restored"
                  : restoreCard.kind === "suspended"
                    ? "Account needs a review"
                    : restoreCard.kind === "claimedElsewhere"
                      ? "Profile already linked"
                      : "We found your BuyChat profile"}
              </p>
              <p className="truncate text-xs text-ink-2">
                {restoreCard.profile.displayName ?? restoreCard.profile.username ?? "BuyChat member"}
                {restoreCard.profile.username && restoreCard.profile.displayName
                  ? ` · @${restoreCard.profile.username}`
                  : ""}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-ink-2">
                {[
                  restoreCard.profile.business?.name ?? restoreCard.profile.vendor?.businessName,
                  restoreCard.profile.city,
                  restoreCard.profile.kycVerified ? "KYC verified" : null,
                  restoreCard.profile.memberSince
                    ? `member since ${restoreCard.profile.memberSince.slice(0, 4)}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
          </div>
          {restoreCard.kind === "available" && (
            <>
              <p className="mt-3 text-xs leading-relaxed text-ink-2">
                Link your {restoreCard.profile.phoneMask ?? "BuyChat"} phone number to
                {isConnected && address ? " this wallet" : " your wallet"} to restore your
                profile. You’ll sign one message to prove it’s your wallet. No payment, no money moves.
              </p>
              {isConnected ? (
                <Button
                  size="sm"
                  className="mt-3 w-full"
                  disabled={busy !== null}
                  onClick={onClaimRestore}
                >
                  {busy === "restore-claim" ? "Waiting for signature…" : "Link my wallet & restore"}
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="mt-3 w-full"
                  disabled={busy !== null || !primaryWalletConnector}
                  onClick={() => primaryWalletConnector && onConnectWallet(primaryWalletConnector)}
                >
                  Sign in with a wallet to restore
                </Button>
              )}
            </>
          )}
          {restoreCard.kind === "bound" && (
            <Button size="sm" className="mt-3 w-full" onClick={onClose}>
              Done
            </Button>
          )}
          {restoreCard.kind === "claimedElsewhere" && (
            <p className="mt-3 text-xs leading-relaxed text-ink-2">
              This profile is already linked to a wallet. Sign in with that wallet and it will
              restore here automatically.
            </p>
          )}
          {restoreCard.kind === "suspended" && (
            <p className="mt-3 text-xs leading-relaxed text-ink-2">
              This BuyChat account is suspended and needs a human review before it can be
              restored. Contact support with your phone number and we’ll help.
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-negative/25 bg-negative/10 px-3 py-2 text-center text-xs text-negative">
          {error}
        </p>
      )}

      <div className="mt-4 flex items-center justify-center gap-1.5 rounded-xl border border-line/80 bg-surface-2/40 px-3 py-2.5 text-[11px] text-ink-2">
        <Step n={1} label="Sign in" active />
        <span className="text-ink-2/50">→</span>
        <Step n={2} label="KYC" />
        <span className="text-ink-2/50">→</span>
        <Step n={3} label="Anchor wallet" />
      </div>

      <p className="mt-3 text-center text-xs leading-relaxed text-ink-2">
        Sign in with any method you like. Your money stays in your own wallet.
      </p>

      <div className="mt-3 text-center">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
        >
          Guest browse
        </button>
      </div>
    </Modal>
  );
}

function Step({ n, label, active = false }: { n: number; label: string; active?: boolean }) {
  return (
    <span className={`flex items-center gap-1 ${active ? "font-semibold text-ink" : ""}`}>
      <span
        className={`grid h-4 w-4 place-items-center rounded-full text-[9px] font-semibold ${
          active ? "bg-accent text-accent-ink" : "bg-surface-3 text-ink-2"
        }`}
      >
        {n}
      </span>
      {label}
    </span>
  );
}
