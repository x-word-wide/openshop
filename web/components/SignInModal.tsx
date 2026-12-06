"use client";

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

/// Sign-in / onboarding (UI §3.2): arrive with anything. Six familiar methods, no
/// password field, no seed phrase. Each method opens the same Smart Account — the login is
/// a key to the account, not the account itself. "Wallet" is wired (RainbowKit); the
/// passkey/social methods share the account surface but await SDK wiring.
export default function SignInModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { openConnectModal } = useConnectModal();

  const methods: {
    id: string;
    label: string;
    icon: Icon;
    wired?: boolean;
  }[] = [
    { id: "passkey", label: "Passkey", icon: Fingerprint },
    { id: "google", label: "Google", icon: GoogleLogo },
    { id: "telegram", label: "Telegram", icon: PaperPlaneTilt },
    { id: "email", label: "Email", icon: EnvelopeSimple },
    { id: "phone", label: "Phone", icon: DeviceMobile },
    { id: "wallet", label: "Wallet", icon: Wallet, wired: true },
  ];

  return (
    <Modal open={open} onClose={onClose} title="">
      <div className="flex flex-col items-center text-center">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-accent text-accent-ink">
          <BoundingBox size={24} weight="bold" />
        </span>
        <h2 className="mt-3 text-lg font-semibold tracking-tight">OpenShop</h2>
        <p className="mt-1 text-sm text-ink-2">Continue with</p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2">
        {methods.map((m) => {
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              disabled={!m.wired}
              onClick={() => {
                if (m.id === "wallet") {
                  onClose();
                  openConnectModal?.();
                }
              }}
              className="flex h-11 items-center gap-3 rounded-lg border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Icon size={18} weight="duotone" />
              {m.label}
              {m.wired && <span className="ml-auto text-xs font-normal text-ink-2">ready</span>}
            </button>
          );
        })}
      </div>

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
