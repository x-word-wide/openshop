"use client";

import { useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import { BellSlash, ArrowLeft, ArrowClockwise, Warning, CheckCircle } from "@phosphor-icons/react";
import { usePrefs, updatePrefs, type Prefs } from "@/lib/useNotifications";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { ConnectPrompt } from "@/components/ui/ConnectPrompt";
import { errorText } from "@/lib/validate";

const CATEGORIES: { id: keyof Prefs; label: string; description: string }[] = [
  { id: "deals", label: "Deals", description: "Escrow lifecycle, milestones, disputes" },
  { id: "money", label: "Money", description: "Funding, releases, refunds" },
  { id: "agent", label: "Agent", description: "Agent key grants/revokes, approvals" },
  { id: "identity", label: "Identity", description: "KYC, account linking" },
  { id: "system", label: "System", description: "Protocol config, general" },
];

export default function NotificationPreferencesPage() {
  const { address } = useAccount();
  const { prefs, loading, error, refresh } = usePrefs(address);
  const [pending, setPending] = useState<keyof Prefs | null>(null);
  const [local, setLocal] = useState<Prefs | null>(null);

  const effective = local ?? prefs;

  async function handleToggle(category: keyof Prefs) {
    if (!address || !effective) return;
    const previous = effective;
    const next: Prefs = { ...effective, [category]: !effective[category] };
    setLocal(next);
    setPending(category);
    try {
      await updatePrefs(address, next);
      toast.success(`${CATEGORIES.find((c) => c.id === category)?.label} notifications ${next[category] ? "on" : "off"}`);
    } catch (e) {
      setLocal(previous);
      toast.error("Could not save preference", {
        description: errorText(e, "notification service unavailable"),
      });
    } finally {
      setPending(null);
    }
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <Link
        href="/notifications"
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        <ArrowLeft size={14} /> Back to notifications
      </Link>

      <div className="mb-6">
        <p className="eyebrow">Settings</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Notification preferences</h1>
        <p className="mt-1 text-sm text-ink-2">
          Choose which notifications you want to receive for this wallet.
        </p>
      </div>

      {!address ? (
        <ConnectPrompt
          icon={<BellSlash size={26} />}
          title="No wallet connected"
          description="Connect your wallet to manage notification preferences."
          backHref={null}
        />
      ) : (
        <>
          {error && (
            <Card className="mb-4 p-4">
              <div className="flex items-start gap-2 text-negative">
                <Warning size={16} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">Could not load preferences</p>
                  <p className="mt-0.5 text-xs">{error}</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => refresh()}>
                  <ArrowClockwise size={13} /> Retry
                </Button>
              </div>
            </Card>
          )}

          {loading && !effective ? (
            <Card className="p-6 text-center">
              <p className="text-sm text-ink-2">Loading preferences…</p>
            </Card>
          ) : effective ? (
            <Card className="divide-y divide-line p-0">
              {CATEGORIES.map((category) => {
                const on = effective[category.id];
                const isPending = pending === category.id;
                return (
                  <div
                    key={category.id}
                    className="flex items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-ink">{category.label}</h3>
                      <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{category.description}</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={on}
                      aria-label={`${category.label} notifications`}
                      onClick={() => void handleToggle(category.id)}
                      disabled={pending !== null}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:opacity-60 ${
                        on ? "bg-accent" : "bg-surface-3"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform duration-200 ${
                          on ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </Card>
          ) : (
            <Card className="p-6 text-center">
              <p className="text-sm text-ink-2">No preference record exists for this wallet yet.</p>
            </Card>
          )}

          {!error && effective && (
            <p className="mt-4 flex items-center gap-1.5 text-xs text-ink-2">
              <CheckCircle size={14} className="text-positive" /> Changes save to the notification service and confirm with a toast.
            </p>
          )}
        </>
      )}
    </main>
  );
}
