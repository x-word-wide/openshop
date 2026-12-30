"use client";

import { useEffect, useState } from "react";
import { CheckCircle, Warning, ArrowDown, XCircle } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatNaira } from "@/lib/money-format";
import type { WithdrawState } from "@/lib/useWallet";

/// WithdrawModal - the on-chain withdrawal flow (BuyChat 3.0 plan P1 §5).
///
/// Three phases, mirroring the transaction lifecycle:
///   1. Request - review what will be withdrawn (arm step, two-step pattern).
///   2. Pending - the transaction is signed and waiting for on-chain confirmation.
///   3. Confirmed / Failed - the chain has spoken; the balance only changed because
///      the Refunded event landed.
///
/// Withdrawal is FoodBarnVault.refund(): it returns the full spendable balance
/// (available + foodPool + pendingFee). Food-only credit is never returned as cash.
export function WithdrawModal({
  open,
  onClose,
  state,
  withdrawableKobo,
  onWithdraw,
}: {
  open: boolean;
  onClose: () => void;
  state: WithdrawState;
  withdrawableKobo: bigint;
  onWithdraw: () => void;
}) {
  const [armed, setArmed] = useState(false);

  // Reset the arm state whenever the modal closes or the flow completes.
  useEffect(() => {
    if (!open || state.phase === "confirmed" || state.phase === "failed") {
      setArmed(false);
    }
  }, [open, state.phase]);

  const pending = state.phase === "pending";
  const confirmed = state.phase === "confirmed";
  const failed = state.phase === "failed";

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!pending) onClose();
      }}
      title={
        confirmed ? "Withdrawal complete" : failed ? "Withdrawal failed" : pending ? "Withdrawing…" : "Withdraw funds"
      }
      footer={
        confirmed ? (
          <Button variant="positive" onClick={onClose}>
            Done
          </Button>
        ) : failed ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button variant="brand" onClick={onWithdraw} disabled={pending}>
              Try again
            </Button>
          </>
        ) : pending ? null : armed ? (
          <>
            <Button variant="secondary" onClick={() => setArmed(false)}>
              Back
            </Button>
            <Button variant="brand" onClick={onWithdraw}>
              Confirm withdrawal
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="brand" onClick={() => setArmed(true)} disabled={withdrawableKobo === 0n}>
              Review withdrawal
            </Button>
          </>
        )
      }
    >
      {confirmed ? (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2 text-positive">
            <CheckCircle size={18} weight="fill" />
            Your withdrawal was confirmed on-chain.
          </p>
          <p className="text-ink-2">
            <span className="font-mono tabular-nums font-medium text-ink">
              {formatNaira(BigInt(state.amountKobo))}
            </span>{" "}
            has left your wallet. The balance updated the moment the chain confirmed.
          </p>
          {state.hash && (
            <p className="break-all font-mono text-xs text-ink-2">tx: {state.hash}</p>
          )}
        </div>
      ) : failed ? (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2 text-negative">
            <XCircle size={18} weight="fill" />
            The withdrawal did not go through.
          </p>
          <p className="text-ink-2">{state.message}</p>
          {state.hash && <p className="break-all font-mono text-xs text-ink-2">tx: {state.hash}</p>}
        </div>
      ) : pending ? (
        <div className="space-y-3 text-sm">
          <p className="flex items-center gap-2">
            <ArrowDown size={18} className="animate-pulse" />
            Waiting for on-chain confirmation…
          </p>
          <p className="text-ink-2">
            Do not close this window. Your balance updates only when the chain confirms the
            withdrawal.
          </p>
          {state.hash && <p className="break-all font-mono text-xs text-ink-2">tx: {state.hash}</p>}
        </div>
      ) : armed ? (
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3">
            <div>
              <dt className="text-xs text-ink-2">Withdrawing</dt>
              <dd className="mt-0.5 font-mono tabular-nums font-medium text-positive">
                {formatNaira(withdrawableKobo)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Method</dt>
              <dd className="mt-0.5 text-sm">On-chain refund</dd>
            </div>
          </dl>
          <p className="text-ink-2">
            This returns your full spendable balance (including any pending fee). Food-only
            credit stays as food-only and is not returned as cash.
          </p>
          <p className="flex items-start gap-1.5 text-xs text-ink-2">
            <Warning size={14} className="mt-0.5 shrink-0" />
            The withdrawal is irreversible once the chain confirms it.
          </p>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <p>
            You are withdrawing{" "}
            <span className="font-mono tabular-nums font-medium">{formatNaira(withdrawableKobo)}</span>{" "}
            from your OpenShop wallet.
          </p>
          <p className="text-ink-2">
            Withdrawing sends your spendable balance back to your wallet as an on-chain transaction.
            Nothing is marked &ldquo;withdrawn&rdquo; until the chain confirms it.
          </p>
          {withdrawableKobo === 0n && (
            <p className="flex items-center gap-1.5 text-xs text-negative">
              <Warning size={13} /> You have no spendable balance to withdraw.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
