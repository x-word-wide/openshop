"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import {
  Storefront,
  PencilSimple,
  Check,
  X,
  CloudArrowUp,
  Warning,
  ArrowLeft,
  ArrowClockwise,
  Copy,
  Trash,
} from "@phosphor-icons/react";
import { CATEGORY_LABELS, type Product } from "@/lib/catalog";
import { toProduct, useCatalog } from "@/lib/useCatalog";
import { toStorefrontEntry, publishStorefront, type PublishResult } from "@/lib/storefront";
import { formatNaira } from "@/lib/money-format";
import { parseNairaKobo, errorText } from "@/lib/validate";
import { useChain } from "@/lib/useChain";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Field, Input, Textarea } from "@/components/ui/Input";
import { ConnectPrompt } from "@/components/ui/ConnectPrompt";
import { StatusPill } from "@/components/ui/StatusPill";
import { ProductImage } from "@/components/ui/ProductImage";
import { useSignIn } from "@/components/shell/SignInProvider";

/// Vendor product management. Edits to your own migrated BuyChat listings are
/// local drafts; "publish" writes the storefront contenthash to the Resolver.
/// Money stays integer kobo - the price field is NGN and is converted with
/// string arithmetic at the storefront boundary.
type Draft = { name: string; priceNaira: string; description: string };

const DRAFT_KEY = "openshop-vendor-drafts";

function loadDrafts(): Record<string, Draft> {
  if (typeof window === "undefined") return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, Draft>) : {};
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
  const { isConnected, address } = useAccount();
  const { account, walletClient } = useChain();
  const { openSignIn } = useSignIn();
  const catalog = useCatalog(address);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDrafts(loadDrafts());
  }, []);

  // Only your own shop's real listings, never sample data.
  const products = useMemo(
    () =>
      catalog.bound && catalog.shop
        ? catalog.products.map((p) => toProduct(p, catalog.shop))
        : [],
    [catalog.bound, catalog.shop, catalog.products],
  );

  const productIds = useMemo(() => new Set(products.map((p) => p.id)), [products]);
  const validDrafts = useMemo(
    () => products.filter((p) => drafts[p.id] && !draftError(drafts[p.id])).length,
    [products, drafts],
  );
  const draftCount = Object.keys(drafts).filter((id) => productIds.has(id)).length;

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
    const d = drafts[id];
    const problem = draftError(d);
    if (problem) {
      toast.error("Draft not saved", { description: problem });
      return;
    }
    saveDrafts(drafts);
    setEditing(null);
    toast.success("Draft saved locally");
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

  function resetDrafts() {
    setDrafts({});
    saveDrafts({});
    setEditing(null);
    setPublishResult(null);
    toast.success("Local drafts cleared");
  }

  async function publish() {
    setError(null);
    setPublishResult(null);
    if (!isConnected || !account) {
      const msg = "Sign in to publish.";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (!catalog.shop) {
      setError("Verify your phone number to link a shop to this wallet first.");
      return;
    }
    for (const [id, d] of Object.entries(drafts)) {
      if (!productIds.has(id)) continue;
      const problem = draftError(d);
      if (problem) {
        const p = products.find((x) => x.id === id);
        const msg = `${p?.name ?? id}: ${problem}`;
        setError(msg);
        toast.error("Fix drafts before publishing", { description: msg });
        return;
      }
    }
    setPublishing(true);
    try {
      const entries = products.map((p) => {
        const d = drafts[p.id];
        const effective: Product = d
          ? {
              ...p,
              name: d.name.trim(),
              priceKobo: parseNairaKobo(d.priceNaira) ?? p.priceKobo,
              description: d.description.trim(),
            }
          : p;
        return toStorefrontEntry(effective);
      });
      const handle = (catalog.shop.ownerHandle ?? catalog.shop.slug ?? "vendor").replace(/^@/, "");
      const result = await publishStorefront({ handle, entries, account, walletClient });
      setPublishResult(result);
      if (result.skipped) {
        toast("Storefront contenthash computed", {
          description: "The resolver isn’t deployed here, so your storefront hash was computed locally and nothing was written on-chain.",
        });
      } else {
        toast.success("Storefront published on-chain", {
          description: `contenthash ${result.contenthash.slice(0, 14)}…`,
        });
      }
    } catch (e) {
      const msg = errorText(e, "publish failed");
      setError(msg);
      toast.error("Publish failed", { description: msg });
    } finally {
      setPublishing(false);
    }
  }

  if (!isConnected) {
    return (
      <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 sm:py-12">
        <ConnectPrompt
          icon={<Storefront size={26} />}
          title="No wallet connected"
          description="Sign in to see your shop and listings."
          backHref="/vendor"
        />
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 sm:py-12">
      <Link
        href="/vendor"
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        <ArrowLeft size={14} /> Back to vendor dashboard
      </Link>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Storefront</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Products</h1>
          <p className="mt-1 text-sm text-ink-2">
            {catalog.shop
              ? `${catalog.shop.name ?? "Your shop"}: ${products.length} live listing${products.length === 1 ? "" : "s"}. Edits stay in this browser until you publish.`
              : "Your shop's real listings appear here once your wallet is linked."}
          </p>
        </div>
        {draftCount > 0 && (
          <div className="flex items-center gap-2">
            <StatusPill icon="lock" tone="warning">
              {validDrafts} local draft{validDrafts === 1 ? "" : "s"}
            </StatusPill>
            <Button variant="ghost" size="sm" onClick={resetDrafts}>
              <Trash size={14} /> Reset drafts
            </Button>
          </div>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 flex items-start gap-1.5 rounded-xl border border-negative/25 bg-negative/5 px-3.5 py-2.5 text-sm text-negative"
        >
          <Warning size={15} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}

      {!catalog.shop ? (
        <Card className="p-8 text-center">
          <Storefront size={28} className="mx-auto text-ink-2" />
          <h2 className="mt-3 text-base font-semibold text-ink">No shop linked to this wallet yet</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-ink-2">
            Verify your BuyChat phone number when you sign in. That links your shop and real
            listings to this wallet.
          </p>
          <Button className="mt-4" onClick={openSignIn}>Sign in to link your shop</Button>
        </Card>
      ) : products.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-medium text-ink">No listings yet</p>
          <p className="mt-1 text-sm text-ink-2">
            Once you add products to your shop, they’ll show up here.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {products.map((p) => {
            const draft = drafts[p.id];
            const isEditing = editing === p.id;
            const draftKobo = draft ? parseNairaKobo(draft.priceNaira) : null;
            const problem = draft ? draftError(draft) : null;
            return (
              <Card key={p.id} className="p-5">
                <div className="flex items-start gap-3">
                  <ProductImage
                    src={p.images[0] ?? null}
                    alt={p.name}
                    className="h-16 w-16 shrink-0 rounded-xl"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {isEditing ? draft?.name || "Untitled" : draft?.name || p.name}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-2">
                      {CATEGORY_LABELS[p.category]} · @{p.handle}
                      {draft && !isEditing && (
                        <span className="ml-1.5 text-accent">· draft</span>
                      )}
                    </p>
                  </div>
                  {!isEditing && (
                    <Button variant="secondary" size="sm" onClick={() => startEdit(p)}>
                      <PencilSimple size={14} /> Edit
                    </Button>
                  )}
                </div>

                {isEditing && draft ? (
                  <div className="mt-4 space-y-3">
                    <Field label="Name">
                      <Input
                        value={draft.name}
                        onChange={(e) => updateDraft(p.id, { name: e.target.value })}
                        autoComplete="off"
                      />
                    </Field>
                    <Field
                      label="Price (NGN)"
                      hint="integer kobo on-chain"
                      error={
                        draft.priceNaira.trim() && !parseNairaKobo(draft.priceNaira)
                          ? "Enter a valid NGN amount, e.g. 12000 or 2500.50."
                          : null
                      }
                    >
                      <Input
                        inputMode="decimal"
                        value={draft.priceNaira}
                        onChange={(e) => updateDraft(p.id, { priceNaira: e.target.value })}
                        placeholder="12000"
                      />
                    </Field>
                    <Field label="Description">
                      <Textarea
                        value={draft.description}
                        onChange={(e) => updateDraft(p.id, { description: e.target.value })}
                        rows={2}
                      />
                    </Field>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button variant="brand" size="sm" onClick={() => saveDraft(p.id)} disabled={Boolean(problem)}>
                        <Check size={14} /> Save draft
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => cancelEdit(p.id)}>
                        <X size={14} /> Cancel
                      </Button>
                      {problem && <span className="text-xs text-negative">{problem}</span>}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex items-start justify-between gap-3">
                    <p className="text-sm leading-relaxed text-ink-2">
                      {draft?.description || p.description}
                    </p>
                    <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
                      {formatNaira(draft ? (draftKobo ?? 0n) : p.priceKobo)}
                    </span>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {catalog.shop && (
        <Card className="mt-6 p-5">
          <CardHeader
            title="Publish storefront"
            subtitle="Computes your storefront hash from your listings and writes it to the Resolver."
          />
          <div className="mt-4 space-y-3">
            {!isConnected && (
              <p className="rounded-xl border border-line bg-surface-2/60 px-3 py-2 text-xs text-ink-2">
                Sign in to publish. Until then your drafts stay in this browser.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="brand"
                onClick={() => void publish()}
                disabled={publishing || !isConnected || products.length === 0}
              >
                <CloudArrowUp size={16} /> {publishing ? "Publishing…" : "Publish storefront"}
              </Button>
              {publishResult && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setPublishResult(null);
                    setError(null);
                    toast("Publish result cleared");
                  }}
                >
                  <ArrowClockwise size={14} /> Clear result
                </Button>
              )}
            </div>

            {publishResult && (
              <div
                className={`rounded-xl border p-3 text-xs ${
                  publishResult.skipped
                    ? "border-warning/30 bg-warning/5"
                    : "border-positive/25 bg-positive/5"
                }`}
              >
                <p className={publishResult.skipped ? "text-warning" : "text-positive"}>
                  {publishResult.skipped
                    ? "The resolver isn’t deployed here. The hash was computed but nothing was written on-chain."
                    : "Storefront published on-chain."}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <code className="break-all font-mono text-[11px] text-ink-2">
                    {publishResult.contenthash}
                  </code>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(publishResult.contenthash);
                        toast.success("Contenthash copied");
                      } catch {
                        toast.error("Clipboard blocked");
                      }
                    }}
                  >
                    <Copy size={13} /> Copy
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}
    </main>
  );
}

function draftError(d: Draft | undefined): string | null {
  if (!d) return null;
  if (!d.name.trim()) return "Name is required.";
  if (!parseNairaKobo(d.priceNaira)) return "Enter a price in NGN (e.g. 12000 or 2500.50).";
  if (!d.description.trim()) return "Description is required.";
  return null;
}
