"use client";

import { useState } from "react";
import type { Address } from "viem";
import { ShieldCheck, MagnifyingGlass } from "@phosphor-icons/react";
import { resolverAbi, kycAbi, CONTRACTS, isDeployed } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { truncateAddress } from "@/lib/money-format";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";

/// Invite to a deal (UI §5.5). Lookup by handle is consent-based: a handle resolves to a
/// verified identity via the Resolver; generic name search returns no identity data. The
/// invitee sees Accept / Decline / Counter with a guardian summary — no funds held yet.
export default function InvitePanel() {
  const { publicClient } = useChain();
  const [handle, setHandle] = useState("");
  const [found, setFound] = useState<{ account: Address; verified: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function find() {
    if (!publicClient || !handle.trim()) return;
    setBusy(true);
    setError(null);
    setFound(null);
    try {
      const account = (await publicClient.readContract({
        address: CONTRACTS.resolver,
        abi: resolverAbi,
        functionName: "accountOf",
        args: [handle.trim().replace(/^@/, "")],
      })) as Address;
      let verified = false;
      try {
        verified = (await publicClient.readContract({
          address: CONTRACTS.kyc,
          abi: kycAbi,
          functionName: "isVerifiedAccount",
          args: [account],
        })) as boolean;
      } catch {
        /* KYC not wired */
      }
      setFound({ account, verified });
    } catch (e: any) {
      setError(e?.message ?? "not found");
    } finally {
      setBusy(false);
    }
  }

  const deployed = isDeployed(CONTRACTS.resolver);

  return (
    <Card className="p-5">
      <CardHeader title="Invite someone" />
      <p className="mt-1 text-sm text-ink-2">
        Lookup is consent-based — a handle resolves to a verified identity; generic name
        search returns nothing.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <Field label="Handle or verified name">
          <Input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@kemi" />
        </Field>
        <Button onClick={find} disabled={busy || !deployed}>
          <MagnifyingGlass size={16} /> Find
        </Button>
      </div>

      {error && <p className="mt-2 text-sm text-negative">{error}</p>}

      {found && (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-line bg-surface-2 p-3">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-accent/10 text-accent">
            @{handle.trim().replace(/^@/, "")}
          </span>
          <div className="text-sm">
            <p className="font-medium">@{handle.trim().replace(/^@/, "")}</p>
            <p className="font-mono text-xs text-ink-2">{truncateAddress(found.account, 4)}</p>
          </div>
          {found.verified && (
            <span className="ml-auto flex items-center gap-1 text-xs text-positive">
              <ShieldCheck size={14} weight="fill" /> Verified
            </span>
          )}
        </div>
      )}

      {found && (
        <div className="mt-3 text-sm text-ink-2">
          <p className="text-xs uppercase tracking-wide text-ink-2">Terms</p>
          <p className="mt-1">24,000 NGN · 2 milestones · 7-day dispute window · cancel rules</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => {
              // TODO: Wire to off-chain invite API or on-chain invite function when available
              alert(`Invite sent to @${handle.trim().replace(/^@/, "")} — they'll see Accept / Decline / Counter`);
            }}>Send invite</Button>
            <Button size="sm" variant="secondary" disabled>Expires in 7 days</Button>
          </div>
          <p className="mt-2 text-xs text-ink-2">
            Invitee sees Accept / Decline / Counter + a guardian summary. No funds held yet.
          </p>
        </div>
      )}
    </Card>
  );
}
