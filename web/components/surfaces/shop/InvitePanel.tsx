"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Address } from "viem";
import { ShieldCheck, MagnifyingGlass, PaperPlaneTilt, Copy, CheckCircle, Clock } from "@phosphor-icons/react";
import { resolverAbi, kycAbi, CONTRACTS, isDeployed } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { truncateAddress } from "@/lib/money-format";
import { parseAddress, errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";

const INVITES_KEY = "openshop.invites";

type InviteRecord = {
  handle: string;
  account: Address;
  sentAt: number;
  expiresAt: number;
};

function loadInvites(): InviteRecord[] {
  try {
    const raw = localStorage.getItem(INVITES_KEY);
    return raw ? (JSON.parse(raw) as InviteRecord[]) : [];
  } catch {
    return [];
  }
}

/// Invite to a deal (UI §5.5). Lookup is consent-based: a handle resolves to a verified
/// identity via the Resolver; generic name search returns no identity data. Sending an
/// invite records a local invite receipt (off-chain invite transport is not deployed yet)
/// - no funds are held or moved by an invite.
export default function InvitePanel() {
  const { publicClient } = useChain();
  const [handle, setHandle] = useState("");
  const [found, setFound] = useState<{ account: Address; verified: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [invites, setInvites] = useState<InviteRecord[]>([]);

  const deployed = isDeployed(CONTRACTS.resolver);

  useEffect(() => {
    setInvites(loadInvites());
  }, []);

  const normalized = handle.trim().replace(/^@/, "").toLowerCase();

  async function find() {
    setError(null);
    setFound(null);
    if (!publicClient || !deployed) {
      setError("The resolver isn&rsquo;t deployed on this network, so handle lookup is unavailable.");
      return;
    }
    if (!/^[a-z0-9_]{2,32}$/.test(normalized)) {
      setError("Enter a handle (2–32 chars: a–z, 0–9, underscore).");
      return;
    }
    setBusy(true);
    try {
      const account = (await publicClient.readContract({
        address: CONTRACTS.resolver,
        abi: resolverAbi,
        functionName: "accountOf",
        args: [normalized],
      })) as Address;
      if (!account || /^0x0{40}$/.test(account)) {
        setError(`@${normalized} has no resolved account.`);
        return;
      }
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
      toast.success(`Found @${normalized}`);
    } catch (e) {
      const msg = errorText(e, "not found");
      setError(msg);
      toast.error("Handle lookup failed", { description: msg });
    } finally {
      setBusy(false);
    }
  }

  function sendInvite() {
    if (!found) return;
    const now = Date.now();
    const record: InviteRecord = {
      handle: normalized,
      account: found.account,
      sentAt: now,
      expiresAt: now + 7 * 86400 * 1000,
    };
    const next = [record, ...invites.filter((i) => i.handle !== record.handle)];
    setInvites(next);
    try {
      localStorage.setItem(INVITES_KEY, JSON.stringify(next));
    } catch {
      /* storage disabled */
    }
    toast.success(`Invite prepared for @${normalized}`, {
      description: "Invitee sees Accept / Decline / Counter + guardian summary. No funds held.",
    });
  }

  async function copyInvite(record: InviteRecord) {
    const text = `BuyChat invite: @${record.handle} (${record.account}). Review the terms at ${window.location.origin}/deal/new`;
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Invite text copied");
    } catch {
      toast.error("Clipboard blocked");
    }
  }

  return (
    <Card className="p-5">
      <CardHeader
        title="Invite someone"
        action={
          invites.length > 0 ? (
            <span className="rounded-full border border-line bg-surface-2/70 px-2.5 py-1 text-[11px] font-medium text-ink-2">
              {invites.length} invite{invites.length === 1 ? "" : "s"} prepared
            </span>
          ) : undefined
        }
      />
      <p className="mt-1 text-sm leading-relaxed text-ink-2">
        Lookup is opt-in. A handle resolves to a verified identity, but generic names
        search returns nothing.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        <Field label="Handle or verified name" className="min-w-[200px] flex-1">
          <Input
            value={handle}
            onChange={(e) => {
              setHandle(e.target.value);
              setFound(null);
              setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !busy && deployed) void find();
            }}
            placeholder="@kemi"
          />
        </Field>
        <Button onClick={find} disabled={busy || !deployed || !normalized}>
          <MagnifyingGlass size={16} /> {busy ? "Looking up…" : "Find"}
        </Button>
      </div>

      {!deployed && (
        <p className="mt-2 text-xs text-warning">
          The resolver isn&rsquo;t deployed here. Handle lookup stays off until NEXT_PUBLIC_RESOLVER is set.
        </p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-negative">{error}</p>}

      {found && (
        <div className="mt-3 rounded-xl border border-line bg-surface-2/55 p-3.5">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
              @{normalized.slice(0, 2)}
            </span>
            <div className="min-w-0 text-sm">
              <p className="truncate font-medium text-ink">@{normalized}</p>
              <p className="font-mono text-xs text-ink-2">{truncateAddress(found.account, 4)}</p>
            </div>
            {found.verified ? (
              <span className="ml-auto inline-flex items-center gap-1 rounded-full border border-positive/25 bg-positive/10 px-2 py-0.5 text-[11px] font-semibold text-positive">
                <ShieldCheck size={13} weight="fill" /> Verified
              </span>
            ) : (
              <span className="ml-auto rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-2">
                Unverified
              </span>
            )}
          </div>

          <div className="mt-3 rounded-xl border border-line bg-surface p-3 text-sm">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">Terms preview</p>
            <p className="mt-1 text-ink-2">
              24,000 NGN · 2 milestones · 7-day dispute window · cancel rules
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={sendInvite}>
                <PaperPlaneTilt size={15} /> Send invite
              </Button>
              <span className="inline-flex items-center gap-1 text-xs text-ink-2">
                <Clock size={13} /> Invite expires in 7 days
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-2">
              Invitee sees Accept / Decline / Counter + a guardian summary. No funds held yet.
              Invite delivery is stored locally until the invite service is deployed.
            </p>
          </div>
        </div>
      )}

      {invites.length > 0 && (
        <ul className="mt-4 space-y-2">
          {invites.map((inv) => (
            <li
              key={inv.handle}
              className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs"
            >
              <CheckCircle size={15} weight="fill" className="shrink-0 text-positive" />
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium text-ink">@{inv.handle}</span>{" "}
                <span className="text-ink-2">
                  · expires {new Date(inv.expiresAt).toLocaleDateString("en-NG")}
                </span>
              </span>
              <button
                type="button"
                onClick={() => copyInvite(inv)}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface-2/60 px-2 py-1 text-[11px] font-medium text-ink-2 transition-colors hover:text-ink"
              >
                <Copy size={12} /> Copy
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
