"use client";

import { useMemo, useState } from "react";
import { MagnifyingGlass, Robot, Tag, Storefront } from "@phosphor-icons/react";
import {
  SAMPLE_CATALOG,
  CATEGORY_LABELS,
  type Product,
  type ProductCategory,
} from "@/lib/catalog";
import { formatNaira } from "@/lib/money-format";
import { CONTRACTS, isDeployed } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { publishStorefront, toStorefrontEntry } from "@/lib/storefront";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { ProductImage } from "@/components/ui/ProductImage";
import { TrustPanel } from "@/components/ui/TrustPanel";

const ALL = "all";

/// Browse / storefront (build plan §5.1): search + category/state filters over a grid of
/// product cards, each with a TrustPanel. Renders the in-repo sample catalog immediately —
/// production listings come from published storefronts (IPFS contenthash on the Resolver).
export default function BrowseSurface() {
  const { account, isConnected, walletClient } = useChain();

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | ProductCategory>(ALL);
  const [state, setState] = useState<string>(ALL);
  const [notice, setNotice] = useState<string | null>(null);

  // Storefront publish (build plan §4.14).
  const [publishHandle, setPublishHandle] = useState("");
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishResult, setPublishResult] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  const states = useMemo(
    () => Array.from(new Set(SAMPLE_CATALOG.map((p) => p.state))).sort(),
    [],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return SAMPLE_CATALOG.filter((p) => {
      if (category !== ALL && p.category !== category) return false;
      if (state !== ALL && p.state !== state) return false;
      if (
        q &&
        !(
          p.name.toLowerCase().includes(q) ||
          p.handle.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        )
      )
        return false;
      return true;
    });
  }, [query, category, state]);

  async function publish() {
    const handle = publishHandle.trim().replace(/^@/, "");
    if (!handle) {
      setPublishError("Enter your @handle to publish.");
      return;
    }
    setPublishBusy(true);
    setPublishError(null);
    setPublishResult(null);
    try {
      const res = await publishStorefront({
        handle,
        entries: SAMPLE_CATALOG.map(toStorefrontEntry),
        account: account!,
        walletClient,
      });
      if (res.skipped) {
        setPublishResult(
          `Resolver not deployed — contenthash computed (${res.contenthash}) but not written on-chain.`,
        );
      } else {
        setPublishResult(`Storefront published — contenthash ${res.contenthash} · tx ${res.txHash}`);
      }
    } catch (e: any) {
      setPublishError(e?.message ?? "publish failed");
    } finally {
      setPublishBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader
          title="Browse"
          action={
            <span className="text-xs text-ink-2">{filtered.length} listing{filtered.length === 1 ? "" : "s"}</span>
          }
        />
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <Field label="Search">
            <div className="relative">
              <MagnifyingGlass
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-2"
              />
              <Input
                aria-label="Search products or handles"
                placeholder="Search products or @handles"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9"
              />
            </div>
          </Field>
          <Field label="Category" className="sm:w-40">
            <select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as "all" | ProductCategory)}
              className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink"
            >
              <option value={ALL}>All categories</option>
              {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="State" className="sm:w-36">
            <select
              aria-label="State"
              value={state}
              onChange={(e) => setState(e.target.value)}
              className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink"
            >
              <option value={ALL}>All states</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Card>

      {notice && (
        <p
          role="status"
          className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2"
        >
          {notice}
        </p>
      )}

      {filtered.length === 0 ? (
        <Card className="p-5">
          <p className="text-sm text-ink-2">
            No listings match your filters — clear the search or pick another category.
          </p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((p) => (
            <ProductCard key={p.id} product={p} onAction={setNotice} />
          ))}
        </div>
      )}

      <Card className="p-5">
        <CardHeader title="Storefront publish" />
        <p className="mt-1 text-sm text-ink-2">
          Build the storefront JSON, pin it to IPFS, and write its contenthash to the
          Resolver so your @handle resolves to it.
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Your @handle" className="w-full sm:w-56">
            <Input
              value={publishHandle}
              onChange={(e) => setPublishHandle(e.target.value)}
              placeholder="kemi"
            />
          </Field>
          <Button onClick={publish} disabled={publishBusy || !isConnected}>
            <Storefront size={16} /> {publishBusy ? "Publishing…" : "Publish storefront"}
          </Button>
        </div>
        {!isConnected && (
          <p className="mt-2 text-xs text-ink-2">Connect a wallet to publish.</p>
        )}
        {!isDeployed(CONTRACTS.resolver) && (
          <p className="mt-2 text-xs text-warning">
            Resolver is not deployed — the contenthash is computed but not written on-chain.
          </p>
        )}
        {publishResult && (
          <p className="mt-2 break-all text-xs text-positive">{publishResult}</p>
        )}
        {publishError && <p className="mt-2 text-sm text-negative">{publishError}</p>}
      </Card>
    </div>
  );
}

/// A product card (§5.1): real image left, name + price + actions and a TrustPanel right.
/// Buttons only open the deal/offer flows — nothing is funded until an on-chain event.
function ProductCard({
  product,
  onAction,
}: {
  product: Product;
  onAction: (msg: string) => void;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-1 sm:grid-cols-2">
        <ProductImage
          src={product.images[0] ?? null}
          alt={product.name}
          className="aspect-[4/3] sm:aspect-auto sm:min-h-full"
        />
        <div className="flex flex-col p-4">
          <p className="text-xs text-ink-2">
            @{product.handle} · {product.state}
          </p>
          <h3 className="mt-1 text-base font-semibold leading-snug">{product.name}</h3>
          <p className="mt-1 font-mono text-[15px] font-medium tabular-nums">
            {formatNaira(product.priceKobo)}
          </p>
          <p className="mt-2 line-clamp-2 text-sm text-ink-2">{product.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() =>
                onAction(
                  `Your agent will open a Deal Room for ${product.name} — milestone escrow, nothing is funded yet.`,
                )
              }
            >
              <Robot size={15} /> Buy with my agent
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                onAction(
                  `Offer flow opens a counter-offer DealSheet for ${product.name} — no funds move until both parties accept.`,
                )
              }
            >
              <Tag size={15} /> Make offer
            </Button>
          </div>
          <TrustPanel
            className="mt-4 border-t border-line pt-3"
            handle={product.handle}
            kycTier={product.kycTier}
            countryCode={product.countryCode}
            settledEscrows={product.settledEscrows}
            upheldDisputes={product.upheldDisputes}
            bondKobo={product.bondKobo}
            ticker={product.ticker}
          />
        </div>
      </div>
    </Card>
  );
}
