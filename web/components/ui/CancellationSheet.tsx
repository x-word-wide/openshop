"use client";

import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { formatNaira, type Kobo } from "@/lib/money-format";

/// Cancellation sheet (UI §5.6): before confirming, show a table of exactly what is
/// refunded, paid and penalised — not prose. On-chain cancellation is deferred (§4.22);
/// when it ships, `onConfirm` calls the vault's cancel and the sheet is wired in the Deal
/// Room in place of the "open a dispute" action once goods are in transit.
export function CancellationSheet({
  open,
  onClose,
  returned,
  fee,
  compensation = 0n,
  reputation,
  onConfirm,
  confirmDisabled,
}: {
  open: boolean;
  onClose: () => void;
  returned: Kobo;
  fee: Kobo;
  compensation?: Kobo;
  reputation: string;
  onConfirm: () => void;
  confirmDisabled?: boolean;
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
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep deal open
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={confirmDisabled}>
            Confirm cancellation
          </Button>
        </>
      }
    >
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-2">
            <th className="py-2 font-medium">What</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.what} className="border-b border-line">
              <td className="py-2">{r.what}</td>
              <td className="py-2 text-right font-mono tabular-nums">{r.amount}</td>
            </tr>
          ))}
          <tr>
            <td className="py-2">Reputation note</td>
            <td className="py-2 text-right text-ink-2">{reputation}</td>
          </tr>
        </tbody>
      </table>
      {confirmDisabled && (
        <p className="mt-3 text-xs text-ink-2">
          On-chain cancellation is deferred (§4.22) — this sheet is a preview of the
          refund/fee/penalty disclosure shown before any cancel action.
        </p>
      )}
    </Modal>
  );
}
