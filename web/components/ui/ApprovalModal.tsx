"use client";

import { CheckCircle } from "@phosphor-icons/react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

/// ApprovalModal (UI §4.6) — the UX mirror of the on-chain PolicyAdapter, not the gate
/// itself. Every agent action shows who asked, which policy allows it, the chain effect
/// and the rail state. "Approve always" would write a scoped session-key permission.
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
  onApprove: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Deny
          </Button>
          <Button
            onClick={() => {
              onApprove();
              onClose();
            }}
          >
            {approveLabel}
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
