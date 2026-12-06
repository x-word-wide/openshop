"use client";

import { useState } from "react";
import { decodeEventLog, parseUnits, formatUnits, type Address, type Hex } from "viem";
import { Lock, ChartLineUp } from "@phosphor-icons/react";
import {
  stakeFactoryAbi,
  reputationStakeAbi,
  kycAbi,
  CONTRACTS,
  ZERO_ADDRESS,
  isDeployed,
} from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { hashText, commitmentHash, randomBytes32 } from "@/lib/hash";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

const COLLATERAL_DECIMALS = 6; // USDC

type MarketView = {
  subject: Address; subjectHandle: Hex; metric: number; threshold: bigint;
  creator: Address; bond: bigint; bondSlashed: boolean;
  periodEnd: bigint; resolveAfter: bigint;
  totalYes: bigint; totalNo: bigint; status: number; outcome: boolean;
};

function usdc(v: bigint): string {
  return formatUnits(v, COLLATERAL_DECIMALS);
}

/// Stake (UI §6): reputation markets. Blind commit → reveal (the direction stays hidden
/// until the reveal window), direct take-position, and reputation vouching. The mandatory
/// blind badge and the subject-YES-only rule are enforced on-chain.
export default function StakeSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create market
  const [subject, setSubject] = useState<Address>(ZERO_ADDRESS);
  const [handle, setHandle] = useState("kemi");
  const [metric, setMetric] = useState("1");
  const [threshold, setThreshold] = useState("95");
  const [periodDays, setPeriodDays] = useState("12");
  const [resolveDays, setResolveDays] = useState("13");

  // market detail
  const [marketIdInput, setMarketIdInput] = useState("");
  const [marketId, setMarketId] = useState<Hex | null>(null);
  const [market, setMarket] = useState<MarketView | null>(null);

  // take position
  const [posDirection, setPosDirection] = useState<"yes" | "no">("yes");
  const [posAmount, setPosAmount] = useState("100");

  // blind commit
  const [blindDirection, setBlindDirection] = useState<"yes" | "no">("yes");
  const [blindAmount, setBlindAmount] = useState("100");
  const [committed, setCommitted] = useState<{ direction: boolean; amount: bigint; salt: Hex } | null>(null);

  // reputation
  const [stakeHandle, setStakeHandle] = useState("kemi");
  const [stakeAmount, setStakeAmount] = useState("100");

  function fail(msg: string) { setError(msg); }
  function need() { if (!ready) { fail("Connect a wallet first."); return false; } return true; }

  async function createMarket() {
    if (!need()) return;
    setBusy(true); setError(null);
    try {
      const now = BigInt(Math.floor(Date.now() / 1000));
      const periodEnd = now + BigInt(Number(periodDays) * 86400);
      const resolveAfter = now + BigInt(Number(resolveDays) * 86400);
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "createMarket",
        account: account!,
        args: [subject, hashText(handle), Number(metric), BigInt(threshold), periodEnd, resolveAfter, 0n],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: stakeFactoryAbi, data: log.data, topics: log.topics });
          if (d.eventName === "MarketCreated") {
            const id = (d.args as unknown as { marketId: Hex }).marketId;
            setMarketId(id);
            setMarketIdInput(id);
            await loadMarket(id);
            break;
          }
        } catch { /* not this log */ }
      }
    } catch (e: any) { fail(e?.message ?? "createMarket failed"); } finally { setBusy(false); }
  }

  async function loadMarket(id: Hex) {
    if (!publicClient) return;
    try {
      const m = await publicClient.readContract({ address: CONTRACTS.stakeFactory, abi: stakeFactoryAbi, functionName: "getMarket", args: [id] }) as unknown as MarketView;
      setMarket(m);
    } catch (e: any) { fail(e?.message ?? "read failed"); }
  }

  async function takePosition() {
    if (!need() || !marketId) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "takePosition",
        account: account!,
        args: [marketId, posDirection === "yes", parseUnits(posAmount, COLLATERAL_DECIMALS)],
      });
      await loadMarket(marketId);
    } catch (e: any) { fail(e?.message ?? "takePosition failed"); } finally { setBusy(false); }
  }

  async function blindCommit() {
    if (!need() || !marketId || !publicClient) return;
    setBusy(true); setError(null);
    try {
      const amount = parseUnits(blindAmount, COLLATERAL_DECIMALS);
      const salt = randomBytes32();
      const nullifier = (await publicClient.readContract({
        address: CONTRACTS.kyc, abi: kycAbi, functionName: "accountNullifier", args: [account!],
      })) as Hex;
      const hash = commitmentHash(marketId, blindDirection === "yes", amount, salt, nullifier);
      await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "commit",
        account: account!,
        args: [marketId, amount, hash],
      });
      setCommitted({ direction: blindDirection === "yes", amount, salt });
    } catch (e: any) { fail(e?.message ?? "commit failed"); } finally { setBusy(false); }
  }

  async function reveal() {
    if (!need() || !marketId || !committed) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "reveal",
        account: account!,
        args: [marketId, committed.direction, committed.salt],
      });
      await loadMarket(marketId);
      setCommitted(null);
    } catch (e: any) { fail(e?.message ?? "reveal failed"); } finally { setBusy(false); }
  }

  async function stakeVouch() {
    if (!need()) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({
        address: CONTRACTS.reputationStake,
        abi: reputationStakeAbi,
        functionName: "stake",
        account: account!,
        args: [hashText(stakeHandle), parseUnits(stakeAmount, COLLATERAL_DECIMALS)],
      });
    } catch (e: any) { fail(e?.message ?? "stake failed"); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.stakeFactory);
  const now = Math.floor(Date.now() / 1000);
  const inRevealWindow = market && market.status === 0 && BigInt(now) >= market.periodEnd && BigInt(now) < market.resolveAfter;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm text-ink-2">
        <ChartLineUp size={16} />
        Reputation markets. Blind until settlement; subject-YES-only.
      </div>

      {error && <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          StakeMarketFactory is not deployed — set NEXT_PUBLIC_STAKEFACTORY to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="Create a market" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Subject address">
            <Input value={subject} onChange={(e) => setSubject(e.target.value as Address)} />
          </Field>
          <Field label="Subject handle">
            <Input value={handle} onChange={(e) => setHandle(e.target.value)} />
          </Field>
          <Field label="Metric">
            <Input value={metric} onChange={(e) => setMetric(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Threshold">
            <Input value={threshold} onChange={(e) => setThreshold(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Period (days)">
            <Input value={periodDays} onChange={(e) => setPeriodDays(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Resolve after (days)">
            <Input value={resolveDays} onChange={(e) => setResolveDays(e.target.value)} inputMode="numeric" />
          </Field>
        </div>
        <Button onClick={createMarket} disabled={busy || !isConnected || !deployed} className="mt-4">
          {busy ? "Signing…" : "Create market"}
        </Button>
      </Card>

      <Card className="p-5">
        <CardHeader title="Market" action={market ? <StatusPill icon={market.status === 0 ? "clock" : "verified"} tone={market.status === 0 ? "warning" : "positive"}>{market.status === 0 ? "Open" : "Resolved"}</StatusPill> : undefined} />
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Market id" className="min-w-[280px] flex-1">
            <Input value={marketIdInput} onChange={(e) => setMarketIdInput(e.target.value)} />
          </Field>
          <Button variant="secondary" onClick={() => loadMarket(marketIdInput as Hex)}>Load</Button>
        </div>

        {market && (
          <>
            <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div><dt className="text-xs text-ink-2">Total YES</dt><dd className="mt-1 font-mono text-sm tabular-nums">{usdc(market.totalYes)}</dd></div>
              <div><dt className="text-xs text-ink-2">Total NO</dt><dd className="mt-1 font-mono text-sm tabular-nums">{usdc(market.totalNo)}</dd></div>
              <div><dt className="text-xs text-ink-2">Bond</dt><dd className="mt-1 font-mono text-sm tabular-nums">{usdc(market.bond)}</dd></div>
              <div><dt className="text-xs text-ink-2">Outcome</dt><dd className="mt-1 font-mono text-sm">{market.status === 0 ? "—" : market.outcome ? "YES" : "NO"}</dd></div>
            </dl>

            {market.status === 0 && (
              <div className="mt-4 space-y-4">
                <div className="rounded-lg border border-line bg-surface-2 p-4">
                  <p className="text-xs font-medium uppercase tracking-wide text-ink-2">Take position</p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <SegmentedControl
                      options={[{ id: "yes", label: "YES" }, { id: "no", label: "NO" }]}
                      value={posDirection}
                      onChange={setPosDirection}
                    />
                    <Field label="Amount (USDC)"><Input value={posAmount} onChange={(e) => setPosAmount(e.target.value)} inputMode="decimal" /></Field>
                    <Button size="sm" onClick={takePosition} disabled={busy}>Take</Button>
                  </div>
                </div>

                <div className="rounded-lg border border-line bg-surface-2 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-ink-2">
                    <Lock size={13} /> Blind commit
                  </p>
                  <p className="mt-1 text-xs text-ink-2">Direction stays hidden until the reveal window — access-control based, not cryptographic secrecy.</p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <SegmentedControl
                      options={[{ id: "yes", label: "YES" }, { id: "no", label: "NO" }]}
                      value={blindDirection}
                      onChange={setBlindDirection}
                    />
                    <Field label="Amount (USDC)"><Input value={blindAmount} onChange={(e) => setBlindAmount(e.target.value)} inputMode="decimal" /></Field>
                    <Button size="sm" onClick={blindCommit} disabled={busy}>Commit</Button>
                    {committed && inRevealWindow && (
                      <Button size="sm" variant="positive" onClick={reveal} disabled={busy}>Reveal</Button>
                    )}
                    {committed && !inRevealWindow && (
                      <span className="text-xs text-warning">Committed — reveal opens at the period end.</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader title="Reputation vouch" />
        <p className="mt-1 text-sm text-ink-2">Stake behind a handle&apos;s performance. Slashed on a lost dispute.</p>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Handle"><Input value={stakeHandle} onChange={(e) => setStakeHandle(e.target.value)} /></Field>
          <Field label="Amount (USDC)"><Input value={stakeAmount} onChange={(e) => setStakeAmount(e.target.value)} inputMode="decimal" /></Field>
          <Button onClick={stakeVouch} disabled={busy || !isConnected || !isDeployed(CONTRACTS.reputationStake)}>Stake</Button>
        </div>
      </Card>
    </div>
  );
}
