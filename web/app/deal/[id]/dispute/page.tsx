"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import type { Hex } from "viem";
import { Warning, ArrowLeft, Gavel } from "@phosphor-icons/react";
import Link from "next/link";
import { toast } from "sonner";
import { escrowAbi, CONTRACTS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { Card, CardHeader } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { DisputePanel, type DisputeState } from "@/components/deal/DisputePanel";
import { readPostDisputeRuling } from "@/lib/post-dispute";
import { errorText } from "@/lib/validate";

const POLL_MS = 10_000;

/// Dispute page (BuyChat 3.0 plan P2 §7): dispute filing + resolution display.
///
/// Disputes are on-chain: raising one mints a UMA assertion (the claim is the
/// agreement id), and the oracle resolves it - no admin discretion. This page reads
/// the dispute state from the chain, shows the DisputePanel, and lets a party file a
/// dispute when the deal state allows it.
export default function DisputePage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const { account, isConnected, walletClient, publicClient, ready } = useChain();

  const [state, setState] = useState<DisputeState | null>(null);
  const [status, setStatus] = useState<number | null>(null);
  const [buyer, setBuyer] = useState<string | null>(null);
  const [seller, setSeller] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const validId = /^0x[0-9a-fA-F]{64}$/.test(id);

  const load = useCallback(async () => {
    if (!publicClient || !validId) return;
    try {
      const agreement = (await publicClient.readContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "getAgreement",
        args: [id as Hex],
      })) as { buyer: string; seller: string; status: number };
      const [postDisputed, postDisputeRaiser, holdbackForfeited, holdback, disputeBond, postDisputeFee, paidDisputeFee, postRuling] =
        await Promise.all([
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postDisputed", args: [id as Hex] }) as Promise<boolean>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postDisputeRaiser", args: [id as Hex] }) as Promise<string>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "holdbackForfeited", args: [id as Hex] }) as Promise<boolean>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "holdbackOf", args: [id as Hex] }) as Promise<bigint>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "disputeBond" }) as Promise<bigint>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "postDisputeFee" }) as Promise<bigint>,
          publicClient.readContract({ address: CONTRACTS.escrow, abi: escrowAbi, functionName: "paidDisputeFee", args: [id as Hex] }) as Promise<bigint>,
          readPostDisputeRuling(publicClient, id as Hex),
        ]);

      setBuyer(agreement.buyer);
      setSeller(agreement.seller);
      setStatus(agreement.status);

      // Determine resolution state from the status code.
      const buyerWins = agreement.status === 4 ? true : agreement.status === 3 ? false : null;
      // Post-completion ruling: only knowable from the PostDisputeResolved event
      // (resolvePostCompletionDispute clears postDisputed and stores no ruling state).
      // Null while a post-completion dispute is still open, or when none was resolved.
      const ruling = postDisputed ? null : postRuling;
      const raiserSanctioned = postDisputeRaiser !== "0x0000000000000000000000000000000000000000"
        ? ((await publicClient.readContract({
            address: CONTRACTS.escrow,
            abi: escrowAbi,
            functionName: "sanctioned",
            args: [postDisputeRaiser as Hex],
          })) as boolean)
        : false;

      setState({
        mainDisputeOpen: agreement.status === 2,
        postDisputeOpen: postDisputed,
        postDisputeRaiser: postDisputeRaiser === "0x0000000000000000000000000000000000000000" ? null : postDisputeRaiser.toLowerCase(),
        buyerWins,
        postRuling: ruling,
        holdbackForfeited,
        raiserSanctioned,
        disputeBondKobo: disputeBond.toString(),
        postDisputeFeeKobo: postDisputeFee.toString(),
        paidDisputeFeeKobo: paidDisputeFee.toString(),
        holdbackKobo: holdback.toString(),
      });
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "read failed");
    }
  }, [publicClient, id, validId]);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  const role: "buyer" | "seller" | "other" = useMemo(() => {
    if (!account || !buyer || !seller) return "other";
    const a = account.toLowerCase();
    if (a === buyer.toLowerCase()) return "buyer";
    if (a === seller.toLowerCase()) return "seller";
    return "other";
  }, [account, buyer, seller]);

  async function raiseDispute() {
    if (!ready || !account || !walletClient || !publicClient) {
      const msg = "Sign in first.";
      setError(msg);
      toast.error(msg);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const isPost = status === 3;
      const hash = await walletClient.writeContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: isPost ? "raisePostCompletionDispute" : "raiseDispute",
        account,
        args: [id as Hex],
      });
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      await load();
      if (receipt.status === "success") {
        toast.success(isPost ? "Problem reported after delivery" : "Problem reported", {
          description: "The money is held safely until a decision is made.",
        });
      } else {
        const msg = "The transaction didn’t go through.";
        setError(msg);
        toast.error("Dispute failed", { description: msg });
      }
    } catch (e) {
      const msg = errorText(e, "transaction failed");
      setError(msg);
      toast.error("Dispute failed", { description: msg });
    } finally {
      setBusy(false);
    }
  }

  if (!validId) {
    return (
      <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
        <Card className="p-6 text-center">
          <p className="text-sm font-medium text-ink">That deal link isn’t valid</p>
          <p className="mt-1 text-xs text-ink-2">
            The agreement id is missing or incomplete. Nothing was changed or signed.
          </p>
          <div className="mt-4 flex justify-center">
            <Link
              href="/"
              className="inline-flex min-h-11 items-center rounded-xl border border-line bg-surface/80 px-5 py-2.5 text-sm font-semibold text-ink shadow-[var(--shadow-card)] transition-colors hover:border-accent/30"
            >
              Back to shop
            </Link>
          </div>
        </Card>
      </main>
    );
  }

  const canFile =
    role === "buyer" || role === "seller"
      ? status === 1 || status === 3 // FUNDED or SETTLED (post-completion)
      : false;

  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <Link
        href={`/deal/${id}`}
        className="mb-5 inline-flex items-center gap-1.5 text-sm text-ink-2 transition-colors hover:text-ink"
      >
        <ArrowLeft size={14} /> Back to deal
      </Link>

      <div className="mb-6">
        <p className="eyebrow">Dispute</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em]">Dispute room</h1>
        <p className="mt-1 break-all font-mono text-xs text-ink-2">{id}</p>
      </div>

      {error && (
        <p className="mb-4 flex items-center gap-1.5 rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">
          <Warning size={15} /> {error}
        </p>
      )}

      <div className="space-y-5">
        {state ? (
          <DisputePanel state={state} role={role} />
        ) : error ? (
          <Card className="p-6 text-center">
            <p className="text-sm font-medium text-ink">We couldn’t open this dispute</p>
            <p className="mt-1 text-xs text-ink-2">
              The chain read failed. Nothing was changed — check your connection and try again.
            </p>
            <p className="mt-2 text-xs text-negative">{error}</p>
            <div className="mt-4 flex justify-center">
              <Button size="sm" onClick={() => void load()}>
                Try again
              </Button>
            </div>
          </Card>
        ) : (
          <Card className="p-6 text-center">
            <p className="text-sm text-ink-2">Checking your records…</p>
          </Card>
        )}

        {canFile && status !== null && (
          <Card className="p-5">
            <CardHeader title="File a dispute" />
            <div className="mt-3 space-y-3">
              <p className="text-sm text-ink-2">
                {status === 1
                  ? "Report a problem now. The money is held safely while an independent vote decides what happens."
                  : "Report a problem within the time limit. The remaining money is held safely while an independent vote decides."}
              </p>
              <p className="text-xs text-ink-2">
                The on-chain claim is the agreement id. Share supporting evidence with the
                other party out-of-band; the oracle rules on the assertion, not on evidence
                you upload here.
              </p>
              <Button
                variant="danger"
                onClick={() => void raiseDispute()}
                disabled={busy || !isConnected}
              >
                <Gavel size={16} />{" "}
                {busy
                  ? "Signing…"
                  : status === 1
                    ? "Raise dispute"
                    : "Raise post-completion dispute"}
              </Button>
              {!isConnected && (
                <p className="text-xs text-ink-2">Sign in to file a dispute.</p>
              )}
            </div>
          </Card>
        )}
      </div>
    </main>
  );
}
