"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { BellSlash, CheckCircle } from "@phosphor-icons/react";
import { usePrefs, updatePrefs, type Prefs } from "@/lib/useNotifications";

const CATEGORIES = [
  { id: "deals", label: "Deals", description: "Escrow lifecycle, milestones, disputes" },
  { id: "money", label: "Money", description: "Funding, releases, refunds" },
  { id: "agent", label: "Agent", description: "Agent key grants/revokes, approvals" },
  { id: "identity", label: "Identity", description: "KYC, account linking" },
  { id: "system", label: "System", description: "Protocol config, general" },
] as const;

export default function NotificationPreferencesPage() {
  const { address } = useAccount();
  const { prefs, loading, error } = usePrefs(address);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (saved) {
      const timer = setTimeout(() => setSaved(false), 2000);
      return () => clearTimeout(timer);
    }
  }, [saved]);

  async function handleToggle(category: keyof Prefs) {
    if (!address || !prefs) return;
    setSaving(true);
    const newPrefs = { ...prefs, [category]: !prefs[category] };
    await updatePrefs(address, newPrefs);
    setSaving(false);
    setSaved(true);
  }

  if (!address) {
    return (
      <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <BellSlash size={48} className="mx-auto mb-4 text-ink-2" />
          <h1 className="mb-2 text-xl font-semibold">Notification Preferences</h1>
          <p className="text-ink-2">Connect your wallet to manage preferences.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Notification Preferences</h1>
        <p className="mt-1 text-sm text-ink-2">
          Choose which notifications you want to receive.
        </p>
      </div>

      {loading && (
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <p className="text-ink-2">Loading preferences...</p>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-line bg-surface p-6 text-center">
          <p className="text-negative">Error: {error}</p>
        </div>
      )}

      {!loading && !error && prefs && (
        <div className="space-y-4">
          {CATEGORIES.map((category) => (
            <div
              key={category.id}
              className="flex items-center justify-between rounded-lg border border-line bg-surface p-4"
            >
              <div>
                <h3 className="font-medium">{category.label}</h3>
                <p className="mt-1 text-sm text-ink-2">{category.description}</p>
              </div>
              <button
                onClick={() => handleToggle(category.id as keyof Prefs)}
                disabled={saving}
                className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                  prefs[category.id as keyof Prefs] ? "bg-accent" : "bg-surface-3"
                } disabled:opacity-50`}
                aria-label={`Toggle ${category.label} notifications`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    prefs[category.id as keyof Prefs] ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          ))}
        </div>
      )}

      {saved && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-positive/30 bg-positive/10 p-3 text-sm text-positive">
          <CheckCircle size={16} />
          <span>Preferences saved</span>
        </div>
      )}

      <div className="mt-6 text-center">
        <a href="/notifications" className="text-sm text-accent hover:underline">
          Back to notifications
        </a>
      </div>
    </main>
  );
}
