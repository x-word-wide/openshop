"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { Storefront, PencilSimple, Check, X, CloudArrowUp, Warning } from "@phosphor-icons/react";
import { SAMPLE_CATALOG, CATEGORY_LABELS, type Product } from "@/lib/catalog";
import { toStorefrontEntry, publishStorefront, type PublishResult } from "@/lib/storefront";
import { nairaToKobo, formatNaira } from "@/lib/money-format";
import { useChain } from "@/lib/useChain";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";

/// Vendor product management (BuyChat 3.0 plan P2 §6).
///
/// Products are off-chain storefront content: edits are local drafts (localStorage), and
/// "publish" computes the storefront contenthash and writes it to the Resolver when one is
/// deployed and a wallet is connected. Money stays integer kobo — the price field is NGN
/// and is converted to kobo only at the storefront boundary.
///
/// The catalog below is the in-repo sample seed (clearly labelled); production listings
/// come from published storefronts, not this array.
type Draft = { name: string; priceNaira: string; description: string };

const DRAFT_KEY = "openshop-vendor-drafts";

function loadDrafts(): Record<string, Draft> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function saveDrafts(drafts: Record<string, Draft>) {
  try {
    window.localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  } catch {
    /* storage full / private mode */
  }
}

export default function VendorProductsPage() {
  const { isConnected } = useAccount();
  const { account, walletClient } = useChain();
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDrafts(loadDrafts());
  }, []);

  // Merge a product with any local draft overrides.
  const view = (p: Product): { product: Product; draft: Draft | null } => {
    const d = drafts[p.id];
    return { product: p, draft: d ?? null };
  };

  function startEdit(p: Product) {
    setDrafts((prev) => ({
      ...prev,
      [p.id]: prev[p.id] ?? {
        name: p.name,
        priceNaira: (BigInt(p.priceKobo) / 100n).toString(),
        description: p.description,
      },
    }));
    setEditing(p.id);
  }

  function updateDraft(id: string, patch: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  function saveDraft(id: string) {
    saveDrafts(drafts);
    setEditing(null);
  }

  function cancelEdit(id: string) {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      saveDrafts(next);
      return next;
    });
    setEditing(null);
  }

  async function publish() {
    if (!account) return;
    setPublishing(true);
    setError(null);
    try {
      // Publish the effective catalog: sample products with draft overrides applied.
      const entries = SAMPLE_CATALOG.map((p) => {
        const d = drafts[p.id];
        const effective: Product = d
          ? { ...p, name: d.name, priceKobo: nairaToKobo(d.priceNaira), description: d.description }
          : p;
        return toStorefrontEntry(effective);
      });
      const result = await publishStorefront({
        handle: "vendor",
        entries,
        account,
        walletClient,
      });
      setPublishResult(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "publish failed");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 sm:py-12">
      <div className="mb-6">
        <Link href="/vendor" className="mb-2 inline-block text-sm text-ink-2 hover:text-ink">
          ← Back to vendor dashboard
        </Link>
        <h1 className="text-xl font-semibold tracking-tight">Products</h1>
        <p className="mt-1 text-sm text-ink-2">
          Off-chain storefront content. Edits are local drafts; publishing writes the contenthash
          to the Resolver.
        </p>
      </div>

      {error && (
        <p className="mb-4 flex items-center gap-1.5 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          <Warning size={15} /> {error}
        </p>
      )}

      <div className="space-y-4">
        {SAMPLE_CATALOG.map((p) => {
          const { draft } = view(p);
          const isEditing = editing === p.id;
          return (
            <Card key={p.id} className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {isEditing ? draft!.name : p.name}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-2">
                    {CATEGORY_LABELS[p.category]} · @{p.handle}
                  </p>
                </div>
                {!isEditing && (
                  <Button variant="ghost" size="sm" onClick={() => startEdit(p)}>
                    <PencilSimple size={14} /> Edit
                  </Button>
                )}
              </div>

              {isEditing ? (
                <div className="mt-4 space-y-3">
                  <Field label="Name">
                    <Input
                      value={draft!.name}
                      onChange={(e) => updateDraft(p.id, { name: e.target.value })}
                    />
                  </Field>
                  <Field label="Price (NGN)">
                    <Input
                      inputMode="numeric"
                      value={draft!.priceNaira}
                      onChange={(e) => updateDraft(p.id, { priceNaira: e.target.value })}
                    />
                  </Field>
                  <Field label="Description">
                    <Input
                      value={draft!.description}
                      onChange={(e) => updateDraft(p.id, { description: e.target.value })}
                    />
                  </Field>
                  <div className="flex gap-2">
                    <Button variant="brand" size="sm" onClick={() => saveDraft(p.id)}>
                      <Check size={14} /> Save draft
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => cancelEdit(p.id)}>
                      <X size={14} /> Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-sm text-ink-2">{p.description}</p>
                  <span className="shrink-0 font-mono text-sm tabular-nums">
                    {formatNaira(p.priceKobo)}
                  </span>
                </div>
              )}
            </Card>
          );
        })}
      </div>

      {/* Publish */}
      <Card className="mt-6 p-5">
        <CardHeader title="Publish storefront" />
        <div className="mt-3 space-y-3">
          <p className="text-sm text-ink-2">
            Computes the storefront contenthash from your catalog and writes it to the Resolver.
            {publishResult?.skipped && (
              <span className="mt-1 block text-xs text-warning">
                Resolver not deployed or no wallet — contenthash computed but not written.
              </span>
            )}
            {publishResult && !publishResult.skipped && (
              <span className="mt-1 block font-mono text-xs text-positive">
                Published: {publishResult.txHash?.slice(0, 18)}…
              </span>
            )}
          </p>
          <Button
            variant="brand"
            onClick={publish}
            disabled={publishing || !isConnected}
          >
            <CloudArrowUp size={16} /> {publishing ? "Publishing…" : "Publish storefront"}
          </Button>
          {!isConnected && (
            <p className="text-xs text-ink-2">Connect a wallet to publish.</p>
          )}
        </div>
      </Card>
    </main>
  );
}