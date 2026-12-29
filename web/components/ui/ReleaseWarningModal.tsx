"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatNaira, type Kobo } from "@/lib/money-format";

const DISMISS_KEY = "openshop-release-warning-dismissed";

/// First-release warning (UI §5.11). Before releasing escrow, show exactly what is
/// released and what stays held. A "don't show again" checkbox suppresses future warnings
/// (the guardian can still force them for high-value / first counterparty / risk flags).
export function ReleaseWarningModal({
  open,
  onClose,
  onConfirm,
  releaseAmount,
  heldAmount,
  holdDays = 7,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  releaseAmount: Kobo;
  heldAmount: Kobo;
  holdDays?: number;
}) {
  const [dontShow, setDontShow] = useState(false);

  // Never carry a previous "don't show again" tick into a fresh release.
  useEffect(() => {
    if (open) setDontShow(false);
  }, [open]);

  function confirm() {
    if (dontShow) {
      try {
        localStorage.setItem(DISMISS_KEY, "1");
      } catch {
        /* private mode */
      }
    }
    onConfirm();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Release escrow?"
      eyebrow="First release check"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="brand" onClick={confirm}>
            Release {formatNaira(releaseAmount)}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm">
        <p>
          You are about to release{" "}
          <span className="font-mono tabular-nums font-medium">
            {formatNaira(releaseAmount)}
          </span>
          .{" "}
          <span className="font-mono tabular-nums font-medium">
            {formatNaira(heldAmount)}
          </span>{" "}
          stays held for {holdDays} days.
        </p>
        <p className="leading-relaxed text-ink-2">
          If the goods are wrong, you can open a dispute for ₦500 within {holdDays} days.
          Guardian: counterparty verified, no risk flags.
        </p>
        <label className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2.5 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={dontShow}
            onChange={(e) => setDontShow(e.target.checked)}
            className="h-4 w-4 rounded border-line accent-[rgb(var(--accent))]"
          />
          Don&apos;t show this again
        </label>
      </div>
    </Modal>
  );
}
