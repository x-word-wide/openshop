// Approval lifecycle → notification ingest bridge.
//
// The embedded host emits an event whenever a prepared agreement becomes a pending
// approval, is confirmed, rejected, or expires. This forwards it to the notification
// service (services/notify) as an `approval` surface event so the user's phone can
// push "Approval needed" / "Approval expired — please sign in".
//
// Best-effort: a missing or unreachable notification service must never affect the
// money gate. If NOTIFY_URL is unset, nothing is sent.

const KIND_TO_EVENT = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  rejected: 'Rejected',
  expired: 'Expired',
};

export function approvalNotificationEvent(approval, { ownerAddress } = {}) {
  const event = KIND_TO_EVENT[approval?.kind];
  if (!event) return null;
  const account = ownerAddress || approval.buyerAddress || approval.sellerAddress || null;
  if (!account) return null;
  return {
    surface: 'approval',
    event,
    tx: approval.confirmToken ?? 'approval',
    logIndex: '0',
    args: {
      account,
      summary: approval.summary ?? null,
      expiresAt: approval.expiresAt ?? null,
      signUrl: approval.signUrl ?? null,
      appLink: approval.appSignUrl ?? null,
    },
  };
}

export async function emitApproval(approval, { notifyUrl, ownerAddress, fetchImpl = fetch } = {}) {
  if (!notifyUrl) return false;
  const event = approvalNotificationEvent(approval, { ownerAddress });
  if (!event) return false;
  try {
    await fetchImpl(`${notifyUrl.replace(/\/+$/, '')}/api/v1/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(event),
    });
    return true;
  } catch {
    return false;
  }
}
