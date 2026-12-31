"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { decodeEventLog, type Hex } from "viem";
import {
  ArrowLeft,
  CheckCircle,
  DeviceMobile,
  SealCheck,
  ShieldCheck,
  Warning,
} from "@phosphor-icons/react";
import { useSignIn } from "@/components/shell/SignInProvider";
import { escrowAbi, CONTRACTS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { formatNaira, truncateAddress, truncateHash } from "@/lib/money-format";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import {
  decodeSignPayload,
  verifyPayload,
  toCreateAgreementArgs,
  type SignPayload,
} from "@/lib/agreement-link";

/// Page target of an agent-issued `signUrl`. It verifies the link against the canonical
/// draft, shows the exact on-chain values, and lets the buyer or seller sign
/// `createAgreement` with their own wallet. It never funds the deal - funding arrives
/// later through the receipt mirror when a payment lands.
export default function NewDealFromAgent() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const { openSignIn } = useSignIn();
  const [payload, setPayload] = useState<SignPayload | null>(null);
  const [rawPayload, setRawPayload] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [txHash, setTxHash] = useState<Hex | null>(null);
  const [agreementId, setAgreementId] = useState<Hex | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const signInPrompted = useRef(false);

  useEffect(() => {
    const raw = window.location.hash.replace(/^#/, "");
    if (!raw) {
      setParseError("The approval link arrived without its payload — the 5-minute window likely closed before it was opened.");
      return;
    }
    setRawPayload(raw);
    try {
      setPayload(decodeSignPayload(raw));
    } catch {
      setParseError("The approval link is incomplete or was cut off.");
    }
  }, []);

  const check = useMemo(() => (payload ? verifyPayload(payload) : null), [payload]);

  const expiresMs = payload?.expiresAt ? Date.parse(payload.expiresAt) : null;
  const hasExpiry = expiresMs != null && Number.isFinite(expiresMs);
  const remainingMs = hasExpiry ? Math.max(0, expiresMs - now) : null;
  const expired = hasExpiry && remainingMs === 0;

  useEffect(() => {
    if (!hasExpiry || agreementId) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasExpiry, agreementId]);

  // Session expired / link incomplete: bring up sign-in with a clear notice instead of
  // leaving the user on a dead error card.
  useEffect(() => {
    if (!ready || isConnected || signInPrompted.current) return;
    if (parseError || expired) {
      signInPrompted.current = true;
      toast("Session expired — please sign in to continue", {
        description: "Nothing was signed and no money moved. Sign in and ask your AI to prepare a fresh sign link.",
      });
      openSignIn();
    }
  }, [ready, isConnected, parseError, expired, openSignIn]);

  const countdown = remainingMs == null ? null : formatCountdown(remainingMs);

  const money = useMemo(() => {
    if (!payload) return null;
    const total = BigInt(payload.draft.amountKobo);
    const feeBps = BigInt(payload.draft.feeBps);
    const fee = feeBps > 0n ? (total * feeBps) / (10_000n - feeBps) : 0n;
    return { total, fee, funded: total + fee };
  }, [payload]);

  const isParty = useMemo(() => {
    if (!payload || !account) return false;
    const a = account.toLowerCase();
    return (
      payload.request.args.buyer.toLowerCase() === a ||
      payload.request.args.seller.toLowerCase() === a
    );
  }, [payload, account]);

  async function sign() {
    if (!ready || !payload || !check?.ok) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "createAgreement",
        account: account!,
        args: toCreateAgreementArgs(payload.request),
      });
      setTxHash(hash);
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
          if (decoded.eventName === "Created") {
            setAgreementId((decoded.args as unknown as { agreementId: Hex }).agreementId);
            break;
          }
        } catch {
          /* not the Created log */
        }
      }
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? "Signing failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Link href="/" className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
          <ArrowLeft size={15} />
          BuyChat
        </Link>
        <span className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2 py-1 text-xs text-ink-2">
          <SealCheck size={14} />
          Agent-prepared
        </span>
      </div>

      {!payload && !parseError && (
        <Card className="p-5">
          <p className="text-sm text-ink-2">Reading the sign link…</p>
        </Card>
      )}

      {parseError && (
        <Card className="p-5">
          <CardHeader
            title="Approval expired or incomplete"
            action={
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-negative/30 bg-negative/5 px-2 py-1 text-xs text-negative">
                <Warning size={14} />
                Session expired
              </span>
            }
          />
          <p className="mt-2 text-sm text-ink-2">{parseError}</p>
          <p className="mt-1 text-sm text-ink-2">
            Nothing was signed and no money moved. Sign in and ask your AI to prepare a fresh
            sign link.
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!isConnected ? (
              <Button onClick={openSignIn}>Sign in</Button>
            ) : (
              <span className="text-xs text-ink-2">
                Signed in — waiting for a fresh sign link from your AI.
              </span>
            )}
          </div>
        </Card>
      )}

      {payload && check && !check.ok && (
        <Card className="border-negative/30 bg-negative/5 p-5">
          <div className="flex items-start gap-2 text-negative">
            <Warning size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">This link did not verify</p>
              <p className="mt-1 text-sm">{check.reason}</p>
              <p className="mt-2 text-xs">
                Do not sign. Ask your AI to prepare the agreement again from the original terms.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {!isConnected && (
                  <Button size="sm" variant="secondary" onClick={openSignIn}>
                    Sign in
                  </Button>
                )}
                <Link
                  href="/"
                  className="inline-flex min-h-9 items-center rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/30"
                >
                  Back to shop
                </Link>
              </div>
            </div>
          </div>
        </Card>
      )}

      {payload && check?.ok && money && (
        <>
          <Card className="p-5">
            <CardHeader
              title="Agreement ready to sign"
              action={
                expired ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-negative/30 bg-negative/5 px-2 py-1 text-xs text-negative">
                    <Warning size={14} />
                    Expired
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-positive/30 bg-positive/5 px-2 py-1 text-xs text-positive">
                    <ShieldCheck size={14} />
                    Verified{countdown ? ` · expires in ${countdown}` : ""}
                  </span>
                )
              }
            />
            <p className="mt-2 text-sm text-ink-2">
              The terms hash matches the draft. Check the parties and amounts, then sign with the
              buyer or seller wallet.
            </p>

            <dl className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-ink-2">Buyer {payload.draft.buyerHandle ? `@${payload.draft.buyerHandle}` : ""}</dt>
                <dd className="mt-1 break-all font-mono text-xs text-ink">
                  {truncateAddress(payload.request.args.buyer, 6)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Seller {payload.draft.sellerHandle ? `@${payload.draft.sellerHandle}` : ""}</dt>
                <dd className="mt-1 break-all font-mono text-xs text-ink">
                  {truncateAddress(payload.request.args.seller, 6)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Deal total</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-ink">{formatNaira(money.total)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Protection fee</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-ink">{formatNaira(money.fee)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Funded total</dt>
                <dd className="mt-1 font-mono text-sm tabular-nums text-ink">{formatNaira(money.funded)}</dd>
              </div>
              <div>
                <dt className="text-xs text-ink-2">Dispute window</dt>
                <dd className="mt-1 text-sm text-ink">{payload.draft.disputeWindowDays} days</dd>
              </div>
            </dl>

            <div className="mt-4">
              <p className="text-xs text-ink-2">Milestones</p>
              <ol className="mt-2 space-y-1.5">
                {payload.draft.milestones.map((m, i) => (
                  <li key={i} className="flex items-center justify-between rounded-lg border border-line px-3 py-2">
                    <span className="text-sm text-ink-2">Milestone {i + 1}</span>
                    <span className="font-mono text-sm tabular-nums text-ink">{formatNaira(m)}</span>
                  </li>
                ))}
              </ol>
            </div>

            {payload.draft.terms && (
              <details className="mt-4 rounded-lg border border-line p-3">
                <summary className="cursor-pointer text-xs font-medium text-ink-2">Terms</summary>
                <p className="mt-2 whitespace-pre-wrap text-sm text-ink-2">{payload.draft.terms}</p>
              </details>
            )}

            <p className="mt-4 break-all font-mono text-[11px] text-ink-2">
              termsHash {payload.request.termsHash}
            </p>
          </Card>

          <Card className="p-5">
            <CardHeader title="Sign" />
            {expired ? (
              <div className="mt-3">
                <div className="flex items-start gap-2 text-negative">
                  <Warning size={18} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="text-sm font-medium">Approval window closed</p>
                    <p className="mt-1 text-sm text-ink-2">
                      This prepared agreement expired after 5 minutes. Nothing was signed and no
                      money moved.
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {!isConnected ? (
                    <Button onClick={openSignIn}>Sign in</Button>
                  ) : (
                    <span className="text-xs text-ink-2">
                      Signed in — ask your AI to prepare the agreement again for a fresh link.
                    </span>
                  )}
                </div>
              </div>
            ) : agreementId ? (
              <div className="mt-3 flex items-start gap-2 text-positive">
                <CheckCircle size={18} className="mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium">Agreement created</p>
                  <p className="mt-1 break-all font-mono text-xs">{agreementId}</p>
                  {txHash && (
                    <p className="mt-1 break-all font-mono text-[11px] text-ink-2">
                      tx {truncateHash(txHash, 10)}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-ink-2">
                    It is not funded yet. Funding arrives through the receipt mirror when the
                    payment lands; the deal room shows the live status.
                  </p>
                  <Link
                    href={`/deal/${agreementId}`}
                    className="mt-2 inline-block text-sm font-semibold text-accent hover:underline"
                  >
                    Open the deal room →
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <p className="mt-2 text-sm text-ink-2">
                  Creating the agreement does not move money. It records the terms on chain; the
                  funded total is what the buyer will pay.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {!isConnected ? (
                    <Button onClick={openSignIn}>Sign in</Button>
                  ) : (
                    <Button onClick={sign} disabled={busy || !ready || !isParty || expired}>
                      {busy ? "Signing…" : "Sign & create agreement"}
                    </Button>
                  )}
                  {rawPayload && (
                    <a
                      href={`openshop://sign#${rawPayload}`}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-accent/30"
                    >
                      <DeviceMobile size={14} />
                      Open in app
                    </a>
                  )}
                  {isConnected && !isParty && (
                    <span className="text-xs text-negative">
                      This wallet is not the buyer or seller. Switch accounts to sign.
                    </span>
                  )}
                </div>
                {error && (
                  <p className="mt-3 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
                    {error}
                  </p>
                )}
              </>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function formatCountdown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
