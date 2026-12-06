"use client";

import { useState } from "react";
import { decodeEventLog, type Hex } from "viem";
import { taskAbi, CONTRACTS, isDeployed, EMPTY_BYTES32 } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { nairaToKobo, formatNaira } from "@/lib/money-format";
import { hashText, hashCode, codeToBytes32 } from "@/lib/hash";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

const STATUS = ["NONE", "POSTED", "ACCEPTED", "FUNDED", "PICKED_UP", "AWAITING_CONFIRMATION", "COMPLETED", "CANCELLED", "DISPUTED"] as const;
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
  poster: `0x${string}`; handler: `0x${string}`;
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
  const [feeNaira, setFeeNaira] = useState("3000");
  const [pickCode, setPickCode] = useState("PICK-7742");
  const [dropCode, setDropCode] = useState("DROP-1189");
  const [proofType, setProofType] = useState(0);

  const [taskId, setTaskId] = useState<Hex | null>(null);
  const [task, setTask] = useState<TaskView | null>(null);
  const [pickupInput, setPickupInput] = useState("");
  const [dropInput, setDropInput] = useState("");
  const [proofInput, setProofInput] = useState("dropoff photo");

  function fail(msg: string) { setError(msg); }
  function need() { if (!ready) { fail("Connect a wallet first."); return false; } return true; }

  async function postTask() {
    if (!need()) return;
    setBusy(true); setError(null);
    try {
      const deadline = BigInt(Math.floor(Date.now() / 1000)) + BigInt(Number(deadlineDays) * 86400);
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.task,
        abi: taskAbi,
        functionName: "postTask",
        account: account!,
        args: [
          account!, hashText(title), hashText(title), hashText(location),
          deadline, nairaToKobo(feeNaira), hashCode(pickCode), hashCode(dropCode),
          proofType, EMPTY_BYTES32, 86400n,
        ],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: taskAbi, data: log.data, topics: log.topics });
          if (d.eventName === "TaskPosted") {
            const id = (d.args as unknown as { taskId: Hex }).taskId;
            setTaskId(id);
            await loadTask(id);
            break;
          }
        } catch { /* not this log */ }
      }
    } catch (e: any) { fail(e?.message ?? "postTask failed"); } finally { setBusy(false); }
  }

  async function loadTask(id: Hex) {
    if (!publicClient) return;
    try {
      const t = await publicClient.readContract({ address: CONTRACTS.task, abi: taskAbi, functionName: "getTask", args: [id] }) as unknown as TaskView;
      setTask(t);
    } catch (e: any) { fail(e?.message ?? "read failed"); }
  }

  async function act(fn: string, args: unknown[]) {
    if (!need() || !taskId) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.task, abi: taskAbi, functionName: fn, account: account!, args: [taskId, ...args] });
      await loadTask(taskId);
    } catch (e: any) { fail(e?.message ?? `${fn} failed`); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.task);
  const meta = task ? statusMeta(task.status) : null;

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          TaskVault is not deployed — set NEXT_PUBLIC_TASK to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="Post a task" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Title (hashed on-chain)">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Location (hashed on-chain)">
            <Input value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
          <Field label="Fee (NGN)">
            <Input value={feeNaira} onChange={(e) => setFeeNaira(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Deadline (days from now)">
            <Input value={deadlineDays} onChange={(e) => setDeadlineDays(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Pickup code">
            <Input value={pickCode} onChange={(e) => setPickCode(e.target.value)} />
          </Field>
          <Field label="Drop code">
            <Input value={dropCode} onChange={(e) => setDropCode(e.target.value)} />
          </Field>
          <Field label="Proof type">
            <select value={proofType} onChange={(e) => setProofType(Number(e.target.value))} className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink">
              {PROOF_TYPE.map((p, i) => <option key={p} value={i}>{p}</option>)}
            </select>
          </Field>
        </div>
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

          <div className="mt-4 flex flex-wrap gap-2">
            {task.status === 1 && <Button size="sm" variant="positive" onClick={() => act("accept", [])} disabled={busy}>Accept</Button>}
            {task.status === 2 && <Button size="sm" onClick={() => act("fund", [])} disabled={busy}>Fund</Button>}
            {task.status === 3 && (
              <div className="flex items-end gap-2">
                <Field label="Pickup code"><Input value={pickupInput} onChange={(e) => setPickupInput(e.target.value)} /></Field>
                <Button size="sm" variant="positive" onClick={() => act("pickup", [codeToBytes32(pickupInput)])} disabled={busy}>Pickup</Button>
              </div>
            )}
            {task.status === 4 && (
              <div className="flex items-end gap-2">
                <Field label="Drop code"><Input value={dropInput} onChange={(e) => setDropInput(e.target.value)} /></Field>
                <Field label="Proof"><Input value={proofInput} onChange={(e) => setProofInput(e.target.value)} /></Field>
                <Button size="sm" onClick={() => act("complete", [codeToBytes32(dropInput), hashText(proofInput)])} disabled={busy}>Complete</Button>
              </div>
            )}
            {task.status === 5 && <Button size="sm" variant="positive" onClick={() => act("confirm", [])} disabled={busy}>Confirm</Button>}
            {task.status === 5 && <Button size="sm" onClick={() => act("autoRelease", [])} disabled={busy}>Auto-release</Button>}
            {(task.status === 1 || task.status === 2) && <Button size="sm" variant="danger" onClick={() => act("cancel", [])} disabled={busy}>Cancel</Button>}
            {task.status >= 3 && task.status <= 5 && <Button size="sm" variant="danger" onClick={() => act("raiseDispute", [])} disabled={busy}>Dispute</Button>}
          </div>
        </Card>
      )}
    </div>
  );
}
