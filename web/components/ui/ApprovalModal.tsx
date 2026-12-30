"use client";

import { useEffect, useState } from "react";
import { CheckCircle, Warning } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { errorText } from "@/lib/validate";

/// ApprovalModal (UI §4.6) - the UX mirror of the on-chain PolicyAdapter, not the gate
/// itself. Every agent action shows who asked, which policy allows it, the chain effect
/// and the rail state. The approve button waits for the callback and surfaces errors
/// without closing, so a failed or rejected wallet signature is never mistaken for done.
export function ApprovalModal({
  open,
  onClose,
  title,
  source,
  policy,
  chain,
  anchor,
  approveLabel = "Approve once",
  onApprove,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  source: string;
  policy: string;
  chain: string;
  anchor?: string;
  approveLabel?: string;
  onApprove: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setBusy(false);
    }
  }, [open]);

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      await onApprove();
      onClose();
    } catch (e) {
      setError(errorText(e, "Approval failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={title}
      eyebrow="Agent approval"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Deny
          </Button>
          <Button onClick={approve} disabled={busy}>
            {busy ? "Waiting for wallet…" : approveLabel}
          </Button>
        </>
      }
    >
      <dl className="space-y-2.5 text-sm">
        <Row label="Source" value={source} />
        <Row label="Policy" value={policy} />
        <Row label="Chain" value={chain} />
        {anchor && (
          <div className="flex items-start justify-between gap-3">
            <dt className="text-ink-2">Anchor</dt>
            <dd className="flex items-center gap-1.5 text-right font-medium text-positive">
              <CheckCircle size={14} weight="fill" /> {anchor}
            </dd>
          </div>
        )}
      </dl>
      {error && (
        <p
          role="alert"
          className="mt-3 flex items-start gap-1.5 rounded-xl border border-negative/25 bg-negative/10 px-3 py-2 text-xs text-negative"
        >
          <Warning size={14} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}
      <p className="mt-3 text-xs leading-relaxed text-ink-2">
        Approving signs the transaction from your wallet. What happens next depends on the chain,
        the UI updates only after confirmation.
      </p>
    </Modal>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="shrink-0 text-ink-2">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}
