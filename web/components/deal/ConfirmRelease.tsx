"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Warning } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatNaira, type Kobo } from "@/lib/money-format";

/// ConfirmRelease — two-step release (arm → confirm), the on-chain analogue of
/// BuyChat's confirm-receipt flow. Step 1 arms the release (shows exactly what moves
/// and what stays held); step 2 requires an explicit typed confirmation before the
/// wallet signs. The chain is the source of truth: nothing is "paid" until the
/// MilestoneReleased event lands.
export function ConfirmRelease({
  open,
  onClose,
  onConfirm,
  releaseAmount,
  heldAmount,
  milestoneNumber,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  releaseAmount: Kobo;
  heldAmount: Kobo;
  milestoneNumber: number;
  busy?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  const [typed, setTyped] = useState("");

  // Reset the arm state whenever the modal closes.
  useEffect(() => {
    if (!open) {
      setArmed(false);
      setTyped("");
    }
  }, [open]);

  const confirmWord = "RELEASE";
  const canConfirm = typed.trim().toUpperCase() === confirmWord;

  return (
    <Modal
      open={open}
      onClose={() => {
        setArmed(false);
        setTyped("");
        onClose();
      }}
      title={armed ? `Release milestone ${milestoneNumber}?` : "Confirm receipt"}
      footer={
        armed ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setArmed(false);
                setTyped("");
              }}
              disabled={busy}
            >
              Back
            </Button>
            <Button variant="positive" onClick={onConfirm} disabled={!canConfirm || busy}>
              {busy ? "Signing…" : `Release ${formatNaira(releaseAmount)}`}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button variant="brand" onClick={() => setArmed(true)}>
              Review release
            </Button>
          </>
        )
      }
    >
      {!armed ? (
        <div className="space-y-3 text-sm">
          <p>
            You are confirming receipt of milestone {milestoneNumber} —{" "}
            <span className="font-mono tabular-nums font-medium">
              {formatNaira(releaseAmount)}
            </span>
            .
          </p>
          <p className="text-ink-2">
            Only confirm when the goods or work are actually delivered. Funds move on-chain
            the moment you confirm; this cannot be undone.
          </p>
        </div>
      ) : (
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-surface-2 p-3">
            <div>
              <dt className="text-xs text-ink-2">Releasing now</dt>
              <dd className="mt-0.5 font-mono tabular-nums font-medium text-positive">
                {formatNaira(releaseAmount)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-2">Stays held</dt>
              <dd className="mt-0.5 font-mono tabular-nums font-medium">
                {formatNaira(heldAmount)}
              </dd>
            </div>
          </dl>
          <p className="text-ink-2">
            Type <span className="font-mono font-semibold text-ink">{confirmWord}</span> to
            confirm. The release is irreversible once signed.
          </p>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={confirmWord}
            autoComplete="off"
            autoCapitalize="characters"
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-sm tracking-widest text-ink placeholder:text-ink-2 focus:border-accent focus:outline-none"
          />
          {!canConfirm && typed.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-negative">
              <Warning size={13} /> Type {confirmWord} exactly to enable the release.
            </p>
          )}
          <p className="flex items-start gap-1.5 text-xs text-ink-2">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            After release, a post-completion window lets either party dispute before the
            holdback moves.
          </p>
        </div>
      )}
    </Modal>
  );
}
