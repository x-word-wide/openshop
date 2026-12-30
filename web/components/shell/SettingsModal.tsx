"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Bell,
  Gear,
  Moon,
  Sun,
  Storefront,
  Wallet,
  Robot,
} from "@phosphor-icons/react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";
import { applyTheme, useThemeMode } from "@/lib/useThemeMode";
import { useAgentPolicy, DEFAULT_POLICY } from "@/lib/useAgentPolicy";
import { koboToNaira } from "@/lib/money-format";
import { parseNairaKobo } from "@/lib/validate";

/// Settings modal: theme, agent spend limit, pause switch and shortcuts to the
/// secondary pages. Every control writes immediately (with feedback) - no dead buttons.
export function SettingsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const theme = useThemeMode();
  const { policy, update, reset } = useAgentPolicy();
  const [limitInput, setLimitInput] = useState("");
  const [limitError, setLimitError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLimitInput(koboToNaira(policy.dailyLimitKobo).replace(/,/g, ""));
      setLimitError(null);
    }
    // Only seed the field when the dialog opens; live policy changes happen via Save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function saveLimit() {
    // Strict string-arithmetic parser: null on malformed or zero - never a silent ₦0.
    const kobo = parseNairaKobo(limitInput);
    if (kobo == null) {
      setLimitError("Enter a Naira amount greater than zero, e.g. 5000 or 2500.50");
      return;
    }
    update({ dailyLimitKobo: kobo.toString() });
    setLimitError(null);
    toast.success(`Agent daily limit set to ${koboToNaira(kobo)} NGN`);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Settings"
      eyebrow="Your space"
      icon={<Gear size={20} />}
      size="md"
      footer={
        <>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              reset();
              setLimitInput(koboToNaira(DEFAULT_POLICY.dailyLimitKobo).replace(/,/g, ""));
              setLimitError(null);
              toast("Agent policy reset to defaults");
            }}
          >
            Reset defaults
          </Button>
          <Button size="sm" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-xs font-medium text-ink-2">Appearance</p>
          <div className="grid grid-cols-2 gap-2">
            {(["light", "dark"] as const).map((mode) => {
              const active = theme === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => applyTheme(mode)}
                  aria-pressed={active}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-all ${
                    active
                      ? "border-accent/45 bg-accent/10 text-ink shadow-[var(--shadow-card)]"
                      : "border-line bg-surface-2/50 text-ink-2 hover:border-ink/20 hover:text-ink"
                  }`}
                >
                  {mode === "light" ? <Sun size={17} /> : <Moon size={17} />}
                  <span className="capitalize">{mode}</span>
                  {active && <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-accent">Active</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="rounded-2xl border border-line bg-surface-2/45 p-3.5">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink">
            <Robot size={17} className="text-accent" />
            Picks agent
            <span
              className={`ml-auto inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                policy.paused
                  ? "border-warning/30 bg-warning/10 text-warning"
                  : "border-positive/30 bg-positive/10 text-positive"
              }`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              {policy.paused ? "Paused" : "Live"}
            </span>
          </div>
          <Field label="Daily spend limit (NGN)" hint="per buyer" error={limitError}>
            <div className="flex gap-2">
              <Input
                inputMode="decimal"
                value={limitInput}
                onChange={(e) => {
                  setLimitInput(e.target.value);
                  setLimitError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") saveLimit();
                }}
                placeholder="5000"
              />
              <Button size="sm" variant="secondary" className="h-10 shrink-0" onClick={saveLimit}>
                Save
              </Button>
            </div>
          </Field>
          <p className="mt-2 text-xs text-ink-2">
            Current policy: {koboToNaira(policy.dailyLimitKobo)} NGN/day. Enforced by the
            on-chain PolicyAdapter once the account factory is deployed.
          </p>
          <Button
            size="sm"
            variant={policy.paused ? "positive" : "secondary"}
            className="mt-3 w-full"
            onClick={() => {
              update({ paused: !policy.paused });
              toast(policy.paused ? "Picks agent resumed" : "Picks agent paused", {
                description: policy.paused
                  ? "New deals may be proposed again."
                  : "No new deals will be proposed until you resume.",
              });
            }}
          >
            {policy.paused ? "Resume agent" : "Pause all agent actions"}
          </Button>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <ShortcutLink href="/wallet" icon={<Wallet size={17} />} title="Wallet" sub="Balances and withdrawals" onNavigate={onClose} />
          <ShortcutLink href="/vendor" icon={<Storefront size={17} />} title="Vendor" sub="Your shop and earnings" onNavigate={onClose} />
          <ShortcutLink href="/notifications/preferences" icon={<Bell size={17} />} title="Notifications" sub="Alerts and settings" onNavigate={onClose} />
          <ShortcutLink href="/deal/new" icon={<Robot size={17} />} title="New deal" sub="Describe it or use an agent" onNavigate={onClose} />
        </div>
      </div>
    </Modal>
  );
}

function ShortcutLink({
  href,
  icon,
  title,
  sub,
  onNavigate,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  sub: string;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className="group flex items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2.5 transition-all hover:border-accent/30 hover:bg-surface-2/60"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-accent/10 text-accent">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block truncate text-xs text-ink-2">{sub}</span>
      </span>
    </Link>
  );
}
