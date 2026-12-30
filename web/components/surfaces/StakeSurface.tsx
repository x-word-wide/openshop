"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { decodeEventLog, formatUnits, type Address, type Hex } from "viem";
import { Lock, ChartLineUp, MagnifyingGlass, Warning, Timer } from "@phosphor-icons/react";
import {
  stakeFactoryAbi,
  reputationStakeAbi,
  kycAbi,
  CONTRACTS,
  isDeployed,
} from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { hashText, commitmentHash, randomBytes32 } from "@/lib/hash";
import { parseAddress, parseBytes32, parseDecimalUnits, parseWholeNumber, errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusPill } from "@/components/ui/StatusPill";

const COLLATERAL_DECIMALS = 6; // USDC

const METRICS = [
  { value: "0", label: "0: Repayment rate" },
  { value: "1", label: "1: Dispute rate" },
  { value: "2", label: "2: Volume" },
  { value: "3", label: "3: Custom" },
];

type MarketView = {
  subject: Address; subjectHandle: Hex; metric: number; threshold: bigint;
  creator: Address; bond: bigint; bondSlashed: boolean;
  periodEnd: bigint; resolveAfter: bigint;
  totalYes: bigint; totalNo: bigint; status: number; outcome: boolean;
};

function usdc(v: bigint): string {
  return `${formatUnits(v, COLLATERAL_DECIMALS)} USDC`;
}

/// Stake (UI §6): reputation markets. Blind commit → reveal (the direction stays hidden
/// until the reveal window), direct take-position, and reputation vouching. The mandatory
/// blind badge and the subject-YES-only rule are enforced on-chain.
export default function StakeSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // create market
  const [subject, setSubject] = useState("");
  const [handle, setHandle] = useState("kemi");
  const [metric, setMetric] = useState("1");
  const [threshold, setThreshold] = useState("95");
  const [periodDays, setPeriodDays] = useState("12");
  const [resolveDays, setResolveDays] = useState("13");

  // market detail
  const [marketIdInput, setMarketIdInput] = useState("");
  const [marketId, setMarketId] = useState<Hex | null>(null);
  const [market, setMarket] = useState<MarketView | null>(null);
  const [loadingMarket, setLoadingMarket] = useState(false);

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

  const deploy = useMemo(
    () => ({
      factory: isDeployed(CONTRACTS.stakeFactory),
      reputation: isDeployed(CONTRACTS.reputationStake),
    }),
    [],
  );

  const parsed = useMemo(() => {
    const subjectAddr = parseAddress(subject);
    const handleClean = handle.trim().replace(/^@/, "").toLowerCase();
    const metricN = parseWholeNumber(metric, { min: 0, max: 255 });
    const thresholdN = parseWholeNumber(threshold, { min: 0, max: 1_000_000_000 });
    const periodN = parseWholeNumber(periodDays, { min: 1, max: 365 });
    const resolveN = parseWholeNumber(resolveDays, { min: 1, max: 730 });
    return { subjectAddr, handleClean, metricN, thresholdN, periodN, resolveN };
  }, [subject, handle, metric, threshold, periodDays, resolveDays]);

  const createError = !isConnected
    ? "Sign in to create a market."
    : !deploy.factory
      ? "StakeMarketFactory is not deployed on this network."
      : !parsed.subjectAddr
        ? "Enter a valid subject address."
        : account && parsed.subjectAddr.toLowerCase() === account.toLowerCase()
          ? "Subject cannot be your own connected address."
          : !/^[a-z0-9_]{2,32}$/.test(parsed.handleClean)
            ? "Handle must be 2–32 chars: a–z, 0–9, underscore."
            : parsed.metricN === null
              ? "Metric must be an integer 0–255."
              : parsed.thresholdN === null
                ? "Threshold must be a non-negative whole number."
                : parsed.periodN === null
                  ? "Period must be 1–365 days."
                  : parsed.resolveN === null
                    ? "Resolve-after must be 1–730 days."
                    : parsed.resolveN < parsed.periodN
                      ? "Resolve-after must be at or after the period end."
                      : null;

  const posKobo = useMemo(() => parseDecimalUnits(posAmount, COLLATERAL_DECIMALS), [posAmount]);
  const blindKobo = useMemo(() => parseDecimalUnits(blindAmount, COLLATERAL_DECIMALS), [blindAmount]);
  const stakeKobo = useMemo(() => parseDecimalUnits(stakeAmount, COLLATERAL_DECIMALS), [stakeAmount]);
  const parsedMarketId = useMemo(() => parseBytes32(marketIdInput), [marketIdInput]);

  function fail(msg: string) {
    setError(msg);
    toast.error(msg);
  }

  function requireWallet(what: string): boolean {
    if (!ready || !account || !walletClient || !publicClient) {
      fail(`Sign in to ${what}.`);
      return false;
    }
    return true;
  }

  async function createMarket() {
    if (createError || !parsed.subjectAddr || parsed.metricN === null || parsed.thresholdN === null || parsed.periodN === null || parsed.resolveN === null) {
      fail(createError ?? "Check the market terms.");
      return;
    }
    if (!requireWallet("create a market")) return;
    setBusy(true);
    setError(null);
    try {
      const now = BigInt(Math.floor(Date.now() / 1000));
      const periodEnd = now + parsed.periodN * 86400n;
      const resolveAfter = now + parsed.resolveN * 86400n;
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "createMarket",
        account: account!,
        args: [
          parsed.subjectAddr,
          hashText(parsed.handleClean),
          Number(parsed.metricN),
          parsed.thresholdN,
          periodEnd,
          resolveAfter,
          0n,
        ],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: stakeFactoryAbi, data: log.data, topics: log.topics });
          if (d.eventName === "MarketCreated") {
            created = (d.args as unknown as { marketId: Hex }).marketId;
            break;
          }
        } catch {
          /* not this log */
        }
      }
      if (receipt.status !== "success") {
        fail("Transaction reverted on-chain.");
        return;
      }
      if (created) {
        setMarketId(created);
        setMarketIdInput(created);
        await loadMarket(created);
        toast.success("Market created on-chain", { description: `id ${created.slice(0, 12)}…` });
      } else {
        toast.success("Market creation confirmed on-chain");
      }
    } catch (e) {
      fail(errorText(e, "createMarket failed"));
    } finally {
      setBusy(false);
    }
  }

  async function loadMarket(id: Hex): Promise<MarketView | null> {
    if (!publicClient) {
      fail("No RPC connection.");
      return null;
    }
    setLoadingMarket(true);
    try {
      const m = (await publicClient.readContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "getMarket",
        args: [id],
      })) as unknown as MarketView;
      setMarket(m);
      setMarketId(id);
      setError(null);
      return m;
    } catch (e) {
      setMarket(null);
      fail(errorText(e, "market not found"));
      return null;
    } finally {
      setLoadingMarket(false);
    }
  }

  function loadFromInput() {
    if (!parsedMarketId) {
      fail("Enter a bytes32 market id (0x + 64 hex chars).");
      return;
    }
    void loadMarket(parsedMarketId);
  }

  async function takePosition() {
    if (!marketId) {
      fail("Load a market first.");
      return;
    }
    if (!posKobo) {
      fail("Enter a USDC amount greater than zero (up to 6 decimals).");
      return;
    }
    if (!requireWallet("take a position")) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "takePosition",
        account: account!,
        args: [marketId, posDirection === "yes", posKobo],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      await loadMarket(marketId);
      if (receipt.status === "success") {
        toast.success(`Position taken on ${posDirection.toUpperCase()}`, {
          description: `${usdc(posKobo)} · confirmed on-chain`,
        });
      } else {
        fail("Transaction reverted on-chain.");
      }
    } catch (e) {
      fail(errorText(e, "takePosition failed"));
    } finally {
      setBusy(false);
    }
  }

  async function blindCommit() {
    if (!marketId) {
      fail("Load a market first.");
      return;
    }
    if (!blindKobo) {
      fail("Enter a USDC amount greater than zero (up to 6 decimals).");
      return;
    }
    if (!requireWallet("commit a position")) return;
    setBusy(true);
    setError(null);
    try {
      const salt = randomBytes32();
      const nullifier = (await publicClient!.readContract({
        address: CONTRACTS.kyc,
        abi: kycAbi,
        functionName: "accountNullifier",
        args: [account!],
      })) as Hex;
      const hash = commitmentHash(marketId, blindDirection === "yes", blindKobo, salt, nullifier);
      const txHash = await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "commit",
        account: account!,
        args: [marketId, blindKobo, hash],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash: txHash });
      if (receipt.status !== "success") {
        fail("Commit transaction reverted on-chain.");
        return;
      }
      setCommitted({ direction: blindDirection === "yes", amount: blindKobo, salt });
      await loadMarket(marketId);
      toast.success("Blind commitment confirmed on-chain", {
        description: "Keep this tab open. The salt only lives here for reveal.",
      });
    } catch (e) {
      fail(errorText(e, "commit failed"));
    } finally {
      setBusy(false);
    }
  }

  async function reveal() {
    if (!marketId || !committed) {
      fail("Commit a position first. The reveal salt only lives in this tab.");
      return;
    }
    if (!requireWallet("reveal your commitment")) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.stakeFactory,
        abi: stakeFactoryAbi,
        functionName: "reveal",
        account: account!,
        args: [marketId, committed.direction, committed.salt],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      await loadMarket(marketId);
      if (receipt.status === "success") {
        setCommitted(null);
        toast.success("Position revealed on-chain");
      } else {
        fail("Reveal transaction reverted on-chain.");
      }
    } catch (e) {
      fail(errorText(e, "reveal failed"));
    } finally {
      setBusy(false);
    }
  }

  async function stakeVouch() {
    if (!deploy.reputation) {
      fail("ReputationStake is not deployed on this network.");
      return;
    }
    const clean = stakeHandle.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{2,32}$/.test(clean)) {
      fail("Enter a valid handle (2–32 chars: a–z, 0–9, underscore).");
      return;
    }
    if (!stakeKobo) {
      fail("Enter a USDC stake greater than zero (up to 6 decimals).");
      return;
    }
    if (!requireWallet("stake a vouch")) return;
    setBusy(true);
    setError(null);
    try {
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.reputationStake,
        abi: reputationStakeAbi,
        functionName: "stake",
        account: account!,
        args: [hashText(clean), stakeKobo],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      if (receipt.status === "success") {
        toast.success(`Vouch staked for @${clean}`, { description: `${usdc(stakeKobo)} confirmed on-chain` });
      } else {
        fail("Stake transaction reverted on-chain.");
      }
    } catch (e) {
      fail(errorText(e, "stake failed"));
    } finally {
      setBusy(false);
    }
  }

  const now = BigInt(Math.floor(Date.now() / 1000));
  const inRevealWindow = Boolean(
    market && market.status === 0 && now >= market.periodEnd && now < market.resolveAfter,
  );
  const phaseText = market
    ? market.status !== 0
      ? "Resolved"
      : now < market.periodEnd
        ? "Commit window open"
        : inRevealWindow
          ? "Reveal window open"
          : "Awaiting resolution"
    : null;

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader
          title="Reputation markets"
          subtitle="Blind commit → reveal · subject-YES-only · resolved by the oracle"
          action={
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
              <ChartLineUp size={15} /> Stake
            </span>
          }
        />
      </Card>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-xl border border-negative/25 bg-negative/5 px-3.5 py-2.5 text-sm text-negative"
        >
          <Warning size={15} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}

      {!deploy.factory && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-warning">
          StakeMarketFactory isn&rsquo;t deployed on this network. Set NEXT_PUBLIC_STAKEFACTORY to turn this on.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="Create a market" subtitle="Terms are fixed at creation and hashed on-chain" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Subject address"
            hint="0x…"
            error={subject.trim() && !parseAddress(subject) ? "Enter a valid 0x address." : null}
          >
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
          <Field label="Subject handle" hint="hashed on-chain">
            <Input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@kemi" />
          </Field>
          <Field label="Metric">
            <select
              className="field-select font-sans"
              value={metric}
              onChange={(e) => setMetric(e.target.value)}
              aria-label="Metric"
            >
              {METRICS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Threshold" hint="whole number">
            <Input value={threshold} onChange={(e) => setThreshold(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Period (days)">
            <Input value={periodDays} onChange={(e) => setPeriodDays(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Resolve after (days)" hint="≥ period">
            <Input value={resolveDays} onChange={(e) => setResolveDays(e.target.value)} inputMode="numeric" />
          </Field>
        </div>
        {createError && (isConnected || subject || handle) && (
          <p className="mt-3 text-xs text-ink-2">{createError}</p>
        )}
        <Button onClick={() => void createMarket()} disabled={busy || Boolean(createError)} className="mt-4">
          {busy ? "Signing…" : "Create market"}
        </Button>
      </Card>

      <Card className="p-5">
        <CardHeader
          title="Market"
          action={
            market && phaseText ? (
              <StatusPill
                icon={market.status === 0 ? (inRevealWindow ? "lock" : "clock") : "verified"}
                tone={market.status === 0 ? (inRevealWindow ? "positive" : "warning") : "positive"}
              >
                {phaseText}
              </StatusPill>
            ) : undefined
          }
        />
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field
            label="Market id"
            className="min-w-[260px] flex-1"
            error={marketIdInput.trim() && !parsedMarketId ? "Expected 0x + 64 hex chars." : null}
          >
            <Input
              value={marketIdInput}
              onChange={(e) => setMarketIdInput(e.target.value.trim())}
              placeholder="0x…"
              spellCheck={false}
              autoComplete="off"
            />
          </Field>
          <Button
            variant="secondary"
            onClick={loadFromInput}
            disabled={loadingMarket || busy || !parsedMarketId}
          >
            <MagnifyingGlass size={15} /> {loadingMarket ? "Loading…" : "Load market"}
          </Button>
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
                <div className="rounded-xl border border-line bg-surface-2/50 p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">Take position</p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <SegmentedControl
                      options={[{ id: "yes", label: "YES" }, { id: "no", label: "NO" }]}
                      value={posDirection}
                      onChange={setPosDirection}
                    />
                    <Field
                      label="Amount (USDC)"
                      error={posAmount.trim() && !posKobo ? "Enter a USDC amount > 0" : null}
                    >
                      <Input value={posAmount} onChange={(e) => setPosAmount(e.target.value)} inputMode="decimal" className="w-32" />
                    </Field>
                    <Button size="sm" onClick={() => void takePosition()} disabled={busy || !isConnected || !posKobo}>
                      Take position
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-line bg-surface-2/50 p-4">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-2">
                    <Lock size={13} /> Blind commit
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    Direction stays hidden until the reveal window. That&rsquo;s enforced by access control, not
                    cryptographic secrecy. The salt lives only in this tab.
                  </p>
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <SegmentedControl
                      options={[{ id: "yes", label: "YES" }, { id: "no", label: "NO" }]}
                      value={blindDirection}
                      onChange={setBlindDirection}
                    />
                    <Field
                      label="Amount (USDC)"
                      error={blindAmount.trim() && !blindKobo ? "Enter a USDC amount > 0" : null}
                    >
                      <Input value={blindAmount} onChange={(e) => setBlindAmount(e.target.value)} inputMode="decimal" className="w-32" />
                    </Field>
                    <Button size="sm" onClick={() => void blindCommit()} disabled={busy || !isConnected || !blindKobo}>
                      Commit
                    </Button>
                    {committed && inRevealWindow && (
                      <Button size="sm" variant="positive" onClick={() => void reveal()} disabled={busy || !isConnected}>
                        Reveal
                      </Button>
                    )}
                    {committed && !inRevealWindow && (
                      <span className="inline-flex items-center gap-1 self-center text-xs text-warning">
                        <Timer size={13} /> Committed. Reveal opens at the end of the period.
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Card className="p-5">
        <CardHeader
          title="Reputation vouch"
          subtitle="Stake behind a handle's performance. Slashed on a lost dispute."
        />
        {!deploy.reputation && (
          <p className="mt-2 text-xs text-warning">ReputationStake is not deployed on this network.</p>
        )}
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <Field label="Handle">
            <Input value={stakeHandle} onChange={(e) => setStakeHandle(e.target.value)} placeholder="@kemi" />
          </Field>
          <Field
            label="Amount (USDC)"
            error={stakeAmount.trim() && !stakeKobo ? "Enter a USDC amount > 0" : null}
          >
            <Input value={stakeAmount} onChange={(e) => setStakeAmount(e.target.value)} inputMode="decimal" className="w-32" />
          </Field>
          <Button
            onClick={() => void stakeVouch()}
            disabled={busy || !isConnected || !deploy.reputation || !stakeKobo}
          >
            {busy ? "Signing…" : "Stake"}
          </Button>
        </div>
      </Card>
    </div>
  );
}
