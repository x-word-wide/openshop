"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  MagnifyingGlass,
  Robot,
  Tag,
  Storefront,
  ArrowRight,
  ShieldCheck,
  X,
  Copy,
  GlobeHemisphereWest,
} from "@phosphor-icons/react";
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
import { parseNairaKobo, errorText } from "@/lib/validate";
import { useCatalog, toProduct } from "@/lib/useCatalog";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { ProductImage } from "@/components/ui/ProductImage";
import { TrustPanel } from "@/components/ui/TrustPanel";
import { StatusPill } from "@/components/ui/StatusPill";

const ALL = "all";

type ProductAction = { product: Product; mode: "agent" | "offer" } | null;

/// Browse / storefront (build plan §5.1): search + category/state filters over a grid of
/// product cards, each with a TrustPanel. Renders the in-repo sample catalog immediately —
/// production listings come from published storefronts (IPFS contenthash on the Resolver).
export default function BrowseSurface() {
  const { account, isConnected, walletClient } = useChain();
  const catalog = useCatalog();
  const shopById = useMemo(() => new Map(catalog.shops.map((s) => [s.id, s])), [catalog.shops]);
  const liveProducts = useMemo(
    () => catalog.products.map((p) => toProduct(p, p.shopId ? shopById.get(p.shopId) ?? null : null)),
    [catalog.products, shopById],
  );
  // Migrated BuyChat listings when the indexer serves them; the in-repo sample
  // catalog is only a fallback while the indexer is offline.
  const source = catalog.live ? liveProducts : SAMPLE_CATALOG;

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"all" | ProductCategory>(ALL);
  const [state, setState] = useState<string>(ALL);
  const [action, setAction] = useState<ProductAction>(null);

  // Storefront publish (build plan §4.14).
  const [publishHandle, setPublishHandle] = useState("");
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishResult, setPublishResult] = useState<{ text: string; hash: string; tx?: string } | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);

  const states = useMemo(
    () => Array.from(new Set(source.map((p) => p.state))).sort(),
    [source],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return source.filter((p) => {
      if (category !== ALL && p.category !== category) return false;
      if (state !== ALL && p.state !== state) return false;
      if (
        q &&
        !(
          p.name.toLowerCase().includes(q) ||
          p.handle.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          p.state.toLowerCase().includes(q)
        )
      )
        return false;
      return true;
    });
  }, [query, category, state, source]);

  const hasFilters = query.trim() !== "" || category !== ALL || state !== ALL;

  async function publish() {
    setPublishError(null);
    setPublishResult(null);
    if (!isConnected || !account) {
      setPublishError("Connect a wallet before publishing a storefront.");
      toast.error("Connect a wallet first");
      return;
    }
    const handle = publishHandle.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{2,32}$/.test(handle)) {
      setPublishError("Handle must be 2–32 chars: a–z, 0–9, underscore.");
      return;
    }
    setPublishBusy(true);
    try {
      const res = await publishStorefront({
        handle,
        entries: source.map(toStorefrontEntry),
        account,
        walletClient,
      });
      if (res.skipped) {
        setPublishResult({
          text: `Resolver not deployed — contenthash computed (${res.contenthash}) but not written on-chain.`,
          hash: res.contenthash,
        });
        toast("Storefront contenthash computed", {
          description: "Resolver is not deployed, so nothing was written on-chain.",
        });
      } else {
        setPublishResult({
          text: `Storefront published for @${handle} — contenthash ${res.contenthash}`,
          hash: res.contenthash,
          tx: res.txHash ?? undefined,
        });
        toast.success(`Storefront published for @${handle}`);
      }
    } catch (e) {
      const msg = errorText(e, "publish failed");
      setPublishError(msg);
      toast.error("Publish failed", { description: msg });
    } finally {
      setPublishBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader
          title="Browse"
          subtitle={catalog.live
            ? `Migrated from BuyChat backup (${catalog.source ?? "buychat_2026-12-02_0300.sql.gz"}) — ${catalog.shops.length} shops, ${catalog.products.length} live listings.`
            : "Sample catalog — listings become live when a vendor publishes a storefront."}
          action={
            <span className="rounded-full border border-line bg-surface-2/60 px-2.5 py-1 text-[11px] font-medium text-ink-2">
              {filtered.length} listing{filtered.length === 1 ? "" : "s"}
            </span>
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
                placeholder="Search products, @handles or states"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="pl-9 font-sans"
              />
            </div>
          </Field>
          <Field label="Category" className="sm:w-44">
            <Select
              aria-label="Category"
              value={category}
              onChange={(e) => setCategory(e.target.value as "all" | ProductCategory)}
            >
              <option value={ALL}>All categories</option>
              {(Object.keys(CATEGORY_LABELS) as ProductCategory[]).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="State" className="sm:w-36">
            <Select
              aria-label="State"
              value={state}
              onChange={(e) => setState(e.target.value)}
            >
              <option value={ALL}>All states</option>
              {states.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {hasFilters && (
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <span>Active filters:</span>
            {query.trim() && <Chip label={`“${query.trim()}”`} />}
            {category !== ALL && <Chip label={CATEGORY_LABELS[category]} />}
            {state !== ALL && <Chip label={state} />}
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setCategory(ALL);
                setState(ALL);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-medium text-ink-2 transition-colors hover:text-ink"
            >
              <X size={11} /> Clear
            </button>
          </div>
        )}
      </Card>

      {catalog.live && catalog.shops.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-ink">
            Shops <span className="font-normal text-ink-2">({catalog.shops.length} migrated from BuyChat)</span>
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {catalog.shops.map((s) => (
              <Card key={s.id} className="p-4">
                <div className="flex items-start gap-3">
                  {s.logoUrl && (
                    <span className="shrink-0 overflow-hidden rounded-lg border border-line">
                      <ProductImage src={s.logoUrl} alt={s.name ?? "Shop"} className="h-11 w-11 object-cover" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{s.name ?? "Unnamed shop"}</p>
                    <p className="mt-0.5 text-xs text-ink-2">
                      {s.ownerHandle ? `@${s.ownerHandle}` : ""}{s.state ? ` · ${s.state}` : ""} · {s.productCount} live listing{s.productCount === 1 ? "" : "s"}
                    </p>
                    {s.verificationStatus && s.verificationStatus !== "unverified" && (
                      <p className="mt-1 inline-flex items-center gap-1 text-xs text-positive">
                        <ShieldCheck size={12} /> {s.verificationStatus}
                      </p>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <Card className="flex flex-col items-center p-8 text-center">
          <MagnifyingGlass size={26} className="text-ink-2" />
          <p className="mt-2 text-sm font-medium text-ink">No listings match your filters</p>
          <p className="mt-1 text-sm text-ink-2">Clear the search or pick another category.</p>
          <Button
            size="sm"
            variant="secondary"
            className="mt-3"
            onClick={() => {
              setQuery("");
              setCategory(ALL);
              setState(ALL);
            }}
          >
            Reset filters
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((p) => (
            <ProductCard key={p.id} product={p} onAction={setAction} />
          ))}
        </div>
      )}

      <Card className="p-5">
        <CardHeader title="Storefront publish" subtitle="Pin storefront JSON and write its contenthash to the Resolver" />
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="Your @handle" className="w-full sm:w-56">
            <Input
              value={publishHandle}
              onChange={(e) => {
                setPublishHandle(e.target.value);
                setPublishError(null);
              }}
              placeholder="kemi"
              autoComplete="off"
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
          <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-warning">
            <GlobeHemisphereWest size={13} /> Resolver is not deployed — contenthash is computed but not written on-chain.
          </p>
        )}
        {publishResult && (
          <div className="mt-3 rounded-xl border border-positive/25 bg-positive/5 p-3 text-xs">
            <p className="text-positive">{publishResult.text}</p>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <code className="break-all font-mono text-[11px] text-ink-2">{publishResult.hash}</code>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(publishResult.hash);
                    toast.success("Contenthash copied");
                  } catch {
                    toast.error("Clipboard blocked");
                  }
                }}
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 font-medium text-ink-2 hover:text-ink"
              >
                <Copy size={11} /> Copy
              </button>
              {publishResult.tx && (
                <span className="font-mono text-[11px] text-ink-2">tx {publishResult.tx.slice(0, 18)}…</span>
              )}
            </div>
          </div>
        )}
        {publishError && <p role="alert" className="mt-2 text-sm text-negative">{publishError}</p>}
      </Card>

      <ProductActionModal
        key={action ? `${action.product.id}:${action.mode}` : "closed"}
        action={action}
        onClose={() => setAction(null)}
      />
    </div>
  );
}

function Chip({ label }: { label: string }) {
  return (
    <span className="rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 font-medium text-accent">
      {label}
    </span>
  );
}

/// A product card (§5.1): real image left, name + price + actions and a TrustPanel right.
/// Buttons open a deal/offer sheet that hands off to the real deal flow — nothing is
/// funded until an on-chain event.
function ProductCard({
  product,
  onAction,
}: {
  product: Product;
  onAction: (a: ProductAction) => void;
}) {
  const [hover, setHover] = useState(false);
  return (
    <Card
      className={`group overflow-hidden transition-all duration-300 ${hover ? "shadow-[var(--shadow-lift)]" : ""}`}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2">
        <div className="relative sm:min-h-full">
          <ProductImage
            src={product.images[0] ?? null}
            alt={product.name}
            className="aspect-[4/3] sm:aspect-auto sm:h-full sm:min-h-[220px]"
          />
          <span className="absolute left-2.5 top-2.5 rounded-full bg-canvas/85 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink backdrop-blur-sm">
            {CATEGORY_LABELS[product.category]}
          </span>
        </div>
        <div className="flex flex-col p-4">
          <p className="text-xs text-ink-2">
            @{product.handle} · {product.state}
          </p>
          <h3 className="mt-1 text-base font-semibold leading-snug tracking-[-0.01em] text-ink">
            {product.name}
          </h3>
          <p className="mt-1.5 font-mono text-[16px] font-semibold tabular-nums text-ink">
            {formatNaira(product.priceKobo)}
          </p>
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-ink-2">{product.description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => onAction({ product, mode: "agent" })}
            >
              <Robot size={15} /> Buy with my agent
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onAction({ product, mode: "offer" })}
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

function ProductActionModal({
  action,
  onClose,
}: {
  action: ProductAction;
  onClose: () => void;
}) {
  const product = action?.product ?? null;
  const mode = action?.mode ?? "agent";
  const [offerInput, setOfferInput] = useState("");
  const [prepared, setPrepared] = useState<bigint | null>(null);

  if (!product) return null;

  const offerError =
    offerInput.trim() === ""
      ? null
      : !parseNairaKobo(offerInput)
        ? "Enter a valid NGN amount."
        : parseNairaKobo(offerInput)! >= BigInt(product.priceKobo)
          ? "An offer must be below the listed price."
          : null;

  const summary = `BuyChat offer — ${product.name} (@${product.handle}) · listed ${formatNaira(product.priceKobo)}${prepared ? ` · offer ${formatNaira(prepared)}` : ""}`;

  return (
    <Modal
      open={Boolean(action)}
      onClose={onClose}
      title={mode === "agent" ? "Buy with my agent" : "Make an offer"}
      eyebrow={`@${product.handle} · ${product.state}`}
      icon={mode === "agent" ? <Robot size={20} /> : <Tag size={20} />}
      size="md"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Close
          </Button>
          <Link href="/deal/new" onClick={onClose}>
            <Button size="sm" variant="brand">
              Open deal builder <ArrowRight size={14} />
            </Button>
          </Link>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/45 p-3">
          <ProductImage
            src={product.images[0] ?? null}
            alt={product.name}
            className="h-16 w-16 shrink-0 rounded-xl"
          />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-ink">{product.name}</p>
            <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
              {formatNaira(product.priceKobo)}
            </p>
            <StatusPill icon="verified" tone={product.kycTier === "none" ? "neutral" : "positive"}>
              {product.kycTier === "none" ? "No KYC" : `${product.kycTier.replace("tier", "KYC Tier ")}`}
            </StatusPill>
          </div>
        </div>

        {mode === "agent" ? (
          <div className="space-y-2.5 text-sm leading-relaxed text-ink-2">
            <p className="rounded-xl border border-line bg-surface p-3">
              Your picks agent will prepare a milestone escrow deal for{" "}
              <span className="font-medium text-ink">{formatNaira(product.priceKobo)}</span>{" "}
              with <span className="font-medium text-ink">@{product.handle}</span>. You review
              the terms and sign with your wallet — <span className="font-medium text-ink">nothing is funded automatically</span>.
            </p>
            <ul className="space-y-1.5 text-xs">
              <li className="flex items-start gap-2">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-positive" />
                Funds stay in escrow until you approve the milestone.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-positive" />
                A dispute window protects both sides after delivery.
              </li>
              <li className="flex items-start gap-2">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-positive" />
                Your daily agent limit governs what the agent can propose.
              </li>
            </ul>
          </div>
        ) : (
          <div className="space-y-3">
            <Field
              label="Your offer (NGN)"
              hint={`below ${formatNaira(product.priceKobo)}`}
              error={offerError}
            >
              <Input
                value={offerInput}
                onChange={(e) => {
                  setOfferInput(e.target.value);
                  setPrepared(null);
                }}
                inputMode="decimal"
                placeholder={(Number(product.priceKobo) / 100 * 0.9).toFixed(0)}
              />
            </Field>
            <p className="text-xs leading-relaxed text-ink-2">
              Offers are a starting point for negotiation — no funds move until both parties
              accept terms and the escrow is funded on-chain.
            </p>
            {offerInput.trim() && !offerError && (
              <div className="rounded-xl border border-accent/25 bg-accent/5 p-3 text-xs">
                <p className="font-semibold text-ink">
                  Offer: {formatNaira(parseNairaKobo(offerInput)!)}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => {
                      const kobo = parseNairaKobo(offerInput);
                      if (!kobo) return;
                      setPrepared(kobo);
                      toast.success("Offer terms prepared", {
                        description: "Copy the summary or continue to the deal builder to formalize.",
                      });
                    }}
                  >
                    Prepare offer
                  </Button>
                  {prepared !== null && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(summary);
                          toast.success("Offer summary copied");
                        } catch {
                          toast.error("Clipboard blocked");
                        }
                      }}
                    >
                      <Copy size={14} /> Copy summary
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
