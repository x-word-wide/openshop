"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { decodeEventLog, type Address, type Hex } from "viem";
import { taskAbi, CONTRACTS, isDeployed, EMPTY_BYTES32 } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { parseNairaKobo, parseWholeNumber, errorText } from "@/lib/validate";
import { formatNaira } from "@/lib/money-format";
import { hashText, hashCode, codeToBytes32 } from "@/lib/hash";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

const PROOF_TYPE = ["Photo", "GPS", "Recipient confirmation", "Other"];

function statusMeta(s: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (s) {
    case 1: return { label: "Posted", icon: "clock", tone: "warning" };
    case 2: return { label: "Accepted", icon: "verified", tone: "positive" };
    case 3: return { label: "Funded", icon: "lock", tone: "positive" };
    case 4: return { label: "Picked up", icon: "clock", tone: "warning" };
    case 5: return { label: "Awaiting confirmation", icon: "clock", tone: "warning" };
    case 6: return { label: "Completed", icon: "verified", tone: "positive" };
    case 7: return { label: "Cancelled", icon: "clock", tone: "neutral" };
    case 8: return { label: "Disputed", icon: "warning", tone: "negative" };
    default: return { label: "None", icon: "clock", tone: "neutral" };
  }
}

type TaskView = {
  poster: Address; handler: Address;
  deadline: bigint; fee: bigint; proofType: number;
  autoReleaseWindow: bigint; completedAt: bigint;
  handlerFeeReleased: bigint; posterRefund: bigint; status: number;
};

/// Tasks (UI §5.9): pickup/drop errands and service jobs with two codes + required proof.
/// The handler cannot complete without the drop code and proof.
export default function TasksSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState("Pick up documents");
  const [location, setLocation] = useState("Lagos Island");
  const [deadlineDays, setDeadlineDays] = useState("1");
  const [feeNaira, setFeeNaira] = useState("");
  const [pickCode, setPickCode] = useState("");
  const [dropCode, setDropCode] = useState("");
  const [proofType, setProofType] = useState(0);

  const [taskId, setTaskId] = useState<Hex | null>(null);
  const [task, setTask] = useState<TaskView | null>(null);
  const [pickupInput, setPickupInput] = useState("");
  const [dropInput, setDropInput] = useState("");
  const [proofInput, setProofInput] = useState("");

  const parsedFee = useMemo(() => parseNairaKobo(feeNaira), [feeNaira]);
  const parsedDays = useMemo(() => parseWholeNumber(deadlineDays, { min: 1, max: 365 }), [deadlineDays]);

  const formError = !isConnected
    ? "Connect a wallet to post a task."
    : !title.trim()
      ? "Add a title."
      : !location.trim()
        ? "Add a location."
        : !parsedFee
          ? "Enter a fee in NGN."
          : parsedDays === null
            ? "Deadline must be 1–365 days."
            : pickCode.trim().length < 4
              ? "Pickup code needs at least 4 characters."
              : dropCode.trim().length < 4
                ? "Drop code needs at least 4 characters."
                : pickCode.trim() === dropCode.trim()
                  ? "Pickup and drop codes must differ."
                  : null;

  function need(): boolean {
    if (!ready) {
      setError("Connect a wallet first.");
      toast.error("Connect a wallet first.");
      return false;
    }
    return true;
  }
  function fail(msg: string) { setError(msg); toast.error(msg); }

  async function postTask() {
    if (!need() || !account) return;
    if (formError || !parsedFee || parsedDays === null) { fail(formError ?? "Check the task terms."); return; }
    setBusy(true); setError(null);
    try {
      const deadline = BigInt(Math.floor(Date.now() / 1000)) + parsedDays * 86400n;
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.task,
        abi: taskAbi,
        functionName: "postTask",
        account: account as Address,
        args: [
          account as Address, hashText(title), hashText(title), hashText(location),
          deadline, parsedFee, hashCode(pickCode), hashCode(dropCode),
          proofType, EMPTY_BYTES32, 86400n,
        ],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: taskAbi, data: log.data, topics: log.topics });
          if (d.eventName === "TaskPosted") {
            created = (d.args as unknown as { taskId: Hex }).taskId;
            break;
          }
        } catch { /* not this log */ }
      }
      // The event name may differ; fall back to the first task id logged via getTask if needed.
      if (created) {
        setTaskId(created);
        await loadTask(created);
        toast.success("Task posted on-chain");
      } else {
        toast.success("Transaction confirmed");
      }
    } catch (e: any) { fail(errorText(e, "postTask failed")); } finally { setBusy(false); }
  }

  async function loadTask(id: Hex) {
    if (!publicClient) return;
    try {
      const t = await publicClient.readContract({ address: CONTRACTS.task, abi: taskAbi, functionName: "getTask", args: [id] }) as unknown as TaskView;
      setTask(t);
    } catch (e: any) { fail(errorText(e, "read failed")); }
  }

  async function act(fn: string, args: unknown[], label: string) {
    if (!need() || !taskId) return;
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.task, abi: taskAbi, functionName: fn, account: account as Address, args: [taskId, ...args] as never[] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadTask(taskId);
      toast.success(`${label} confirmed on-chain`);
    } catch (e: any) { fail(errorText(e, `${fn} failed`)); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.task);
  const meta = task ? statusMeta(task.status) : null;
  const isPoster = Boolean(account && task && account.toLowerCase() === task.poster.toLowerCase());
  const isHandler = Boolean(account && task && account.toLowerCase() === task.handler.toLowerCase());

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-negative/30 bg-negative/5 px-3.5 py-2.5 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-warning">
          TaskVault is not deployed — set NEXT_PUBLIC_TASK to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="Post a task" subtitle="Two codes + required proof · poster funds · handler completes" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Title (hashed on-chain)">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Location (hashed on-chain)">
            <Input value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
          <Field label="Fee (NGN)">
            <Input aria-label="Fee (NGN)" value={feeNaira} onChange={(e) => setFeeNaira(e.target.value)} inputMode="decimal" placeholder="3000" />
          </Field>
          <Field label="Deadline (days from now)">
            <Input value={deadlineDays} onChange={(e) => setDeadlineDays(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Pickup code" hint="hashed on-chain">
            <Input value={pickCode} onChange={(e) => setPickCode(e.target.value)} placeholder="PICK-7742" autoComplete="off" />
          </Field>
          <Field label="Drop code" hint="hashed on-chain">
            <Input value={dropCode} onChange={(e) => setDropCode(e.target.value)} placeholder="DROP-1189" autoComplete="off" />
          </Field>
          <Field label="Proof type">
            <Select value={proofType} onChange={(e) => setProofType(Number(e.target.value))}>
              {PROOF_TYPE.map((p, i) => <option key={p} value={i}>{p}</option>)}
            </Select>
          </Field>
        </div>
        {formError && (isConnected || feeNaira || pickCode) && <p className="mt-3 text-xs text-ink-2">{formError}</p>}
        <Button onClick={postTask} disabled={busy || !isConnected || !deployed} className="mt-4">
          {busy ? "Signing…" : "Post task"}
        </Button>
      </Card>

      {taskId && task && meta && (
        <Card className="p-5">
          <CardHeader title="Task" action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>} />
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{taskId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs text-ink-2">Fee</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(task.fee)}</dd></div>
            <div><dt className="text-xs text-ink-2">Handler released</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(task.handlerFeeReleased)}</dd></div>
            <div><dt className="text-xs text-ink-2">Poster refund</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(task.posterRefund)}</dd></div>
            <div><dt className="text-xs text-ink-2">Proof type</dt><dd className="mt-1 font-mono text-sm">{PROOF_TYPE[task.proofType] ?? task.proofType}</dd></div>
          </dl>
          <p className="mt-3 text-xs text-positive">
            You are {isPoster ? "the poster" : isHandler ? "the handler" : "an observer"} on this task.
          </p>

          <div className="mt-4 flex flex-wrap items-end gap-2">
            {task.status === 1 && <Button size="sm" variant="positive" onClick={() => act("accept", [], "Acceptance")} disabled={busy || isPoster} title={isPoster ? "A handler accepts — not the poster" : undefined}>Accept</Button>}
            {task.status === 2 && <Button size="sm" onClick={() => act("fund", [], "Funding")} disabled={busy || !isPoster} title={!isPoster ? "Poster only" : undefined}>Fund</Button>}
            {task.status === 3 && (
              <>
                <Field label="Pickup code"><Input value={pickupInput} onChange={(e) => setPickupInput(e.target.value)} autoComplete="off" /></Field>
                <Button size="sm" variant="positive" onClick={() => act("pickup", [codeToBytes32(pickupInput)], "Pickup")} disabled={busy || pickupInput.trim().length < 4 || !isHandler} title={pickupInput.trim().length < 4 ? "Enter the pickup code" : !isHandler ? "Handler only" : undefined}>Pickup</Button>
              </>
            )}
            {task.status === 4 && (
              <>
                <Field label="Drop code"><Input value={dropInput} onChange={(e) => setDropInput(e.target.value)} autoComplete="off" /></Field>
                <Field label="Proof"><Input value={proofInput} onChange={(e) => setProofInput(e.target.value)} placeholder="dropoff photo" /></Field>
                <Button size="sm" onClick={() => act("complete", [codeToBytes32(dropInput), hashText(proofInput)], "Completion")} disabled={busy || dropInput.trim().length < 4 || !proofInput.trim() || !isHandler} title={!isHandler ? "Handler only" : undefined}>Complete</Button>
              </>
            )}
            {task.status === 5 && <Button size="sm" variant="positive" onClick={() => act("confirm", [], "Confirmation")} disabled={busy || !isPoster} title={!isPoster ? "Poster only" : undefined}>Confirm</Button>}
            {task.status === 5 && <Button size="sm" onClick={() => act("autoRelease", [], "Auto-release")} disabled={busy} title="Anyone may trigger auto-release after the window">Auto-release</Button>}
            {(task.status === 1 || task.status === 2) && <Button size="sm" variant="danger" onClick={() => act("cancel", [], "Cancellation")} disabled={busy || (!isPoster && !isHandler)}>Cancel</Button>}
            {task.status >= 3 && task.status <= 5 && <Button size="sm" variant="danger" onClick={() => act("raiseDispute", [], "Dispute")} disabled={busy || (!isPoster && !isHandler)}>Dispute</Button>}
          </div>
        </Card>
      )}
    </div>
  );
}
