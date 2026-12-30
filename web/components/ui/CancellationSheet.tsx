"use client";

import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatNaira, type Kobo } from "@/lib/money-format";

/// Cancellation sheet (UI §5.6): before confirming, show a table of exactly what is
/// refunded, paid and penalised - not prose. Used for `cancelUnfunded` (sweeps a
/// never-funded agreement after its TTL; nothing moves) and as a disclosure preview for
/// funded deals where unilateral cancel is not available on-chain.
export function CancellationSheet({
  open,
  onClose,
  returned,
  fee,
  compensation = 0n,
  reputation,
  onConfirm,
  confirmDisabled,
  confirmLabel = "Confirm cancellation",
  note,
}: {
  open: boolean;
  onClose: () => void;
  returned: Kobo;
  fee: Kobo;
  compensation?: Kobo;
  reputation: string;
  onConfirm: () => void;
  confirmDisabled?: boolean;
  confirmLabel?: string;
  note?: string;
}) {
  const rows: { what: string; amount: string }[] = [
    { what: "Returned to your wallet", amount: formatNaira(returned) },
    { what: "Disclosed cancellation fee", amount: formatNaira(fee) },
    { what: "Seller compensation", amount: formatNaira(compensation) },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cancel deal?"
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep deal open
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (!confirmDisabled) onConfirm();
              else onClose();
            }}
            disabled={confirmDisabled}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="overflow-hidden rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-surface-2/60">
            <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.12em] text-ink-2">
              <th className="px-3 py-2 font-semibold">What</th>
              <th className="px-3 py-2 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.what} className="border-b border-line">
                <td className="px-3 py-2.5">{r.what}</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums">{r.amount}</td>
              </tr>
            ))}
            <tr>
              <td className="px-3 py-2.5">Reputation note</td>
              <td className="px-3 py-2.5 text-right text-xs text-ink-2">{reputation}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {note && <p className="mt-3 text-xs leading-relaxed text-ink-2">{note}</p>}
    </Modal>
  );
}
