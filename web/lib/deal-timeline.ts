// Deal timeline state machine (BuyChat 3.0 plan P0 §2).
//
// Pure + deterministic: derives the ordered timeline of a deal from on-chain state
// only. No React, no viem, no network - the page feeds it a snapshot read from the
// chain and renders what comes back. Money is integer kobo as decimal strings.
//
// The timeline mirrors the EscrowVault lifecycle exactly:
//   NONE → FUNDED → (milestones released one by one) → SETTLED → holdback window
//   FUNDED → DISPUTED → REFUNDED (buyer wins) | SETTLED (seller wins)
//
// Never label anything "paid" before the chain says so: a step is `done` only when
// the on-chain state proves it happened.

export type DealStatus = 0 | 1 | 2 | 3 | 4 | 5; // NONE, FUNDED, DISPUTED, SETTLED, REFUNDED, CANCELLED

export const STATUS_NAMES = ["NONE", "FUNDED", "DISPUTED", "SETTLED", "REFUNDED", "CANCELLED"] as const;

export interface MilestoneState {
  amountKobo: string; // integer kobo, decimal string
  released: boolean;
}

/// Everything the timeline needs, read from the chain. All money is a decimal
/// string of integer kobo; timestamps are unix seconds as decimal strings.
export interface DealSnapshot {
  status: DealStatus;
  milestones: MilestoneState[];
  fundedAmountKobo: string;
  feeKobo: string;
  releasedAmountKobo: string;
  totalMilestoneKobo: string;
  autoReleaseAt: string; // unix seconds; "0" when not armed
  settledAt: string; // unix seconds; "0" when not settled
  postCompletionWindowSec: string; // seconds
  holdbackKobo: string;
  holdbackReleased: boolean;
  postDisputed: boolean;
}

export type StepState = "done" | "active" | "pending" | "blocked";

export interface TimelineStep {
  id: string;
  label: string;
  detail: string;
  state: StepState;
}

/// Derive the timeline. Pure: same snapshot in, same steps out.
export function buildTimeline(snap: DealSnapshot, nowSec: number): TimelineStep[] {
  const steps: TimelineStep[] = [];
  const cancelled = snap.status === 5;
  const funded = snap.status !== 0 && !cancelled;
  const settled = snap.status === 3;
  const refunded = snap.status === 4;
  const disputed = snap.status === 2;

  // 1. Created - the agreement exists on-chain.
  steps.push({
    id: "created",
    label: "Agreement created",
    detail: "Terms locked on-chain. Nothing has moved yet.",
    state: "done",
  });

  // 1b. Cancelled - swept after the unfunded TTL; never funded, so no money moved.
  if (cancelled) {
    steps.push({
      id: "cancelled",
      label: "Cancelled",
      detail: "Never funded before expiry. No money moved; both parties are released.",
      state: "done",
    });
    return steps;
  }

  // 2. Funded - escrow holds the buyer's money.
  if (funded) {
    steps.push({
      id: "funded",
      label: "Escrow funded",
      detail: "Funds held by the vault. The seller can start work.",
      state: "done",
    });
  } else {
    steps.push({
      id: "funded",
      label: "Awaiting funding",
      detail: "Transfer to the Anchor account. Escrow is credited after attestation.",
      state: "active",
    });
    return steps; // nothing else can happen before funding
  }

  // 3. Milestones - one step per milestone, in order.
  const releasedCount = snap.milestones.filter((m) => m.released).length;
  snap.milestones.forEach((m, i) => {
    const n = i + 1;
    if (m.released) {
      steps.push({
        id: `milestone-${n}`,
        label: `Milestone ${n} released`,
        detail: "Buyer confirmed delivery; funds moved to the seller.",
        state: "done",
      });
    } else if (i === releasedCount && !disputed && !refunded) {
      // The next unreleased milestone is the live one - unless a dispute froze it.
      const autoReady = snap.autoReleaseAt !== "0" && nowSec >= Number(snap.autoReleaseAt);
      steps.push({
        id: `milestone-${n}`,
        label: `Milestone ${n} awaiting confirmation`,
        detail: autoReady
          ? "The dispute window has passed, so this milestone can auto-release."
          : "The seller delivers; the buyer confirms or a dispute is raised.",
        state: "active",
      });
    } else {
      steps.push({
        id: `milestone-${n}`,
        label: `Milestone ${n}`,
        detail: "Queued.",
        state: disputed || refunded ? "blocked" : "pending",
      });
    }
  });

  // 4. Dispute - only when the deal is actually disputed.
  if (disputed) {
    steps.push({
      id: "dispute",
      label: "Problem being reviewed",
      detail: "Funds are frozen. The UMA vote decides the winner. No admin can override it.",
      state: "active",
    });
    return steps; // resolution ends the timeline here (resolved → settled/refunded)
  }

  // 5. Outcome.
  if (refunded) {
    steps.push({
      id: "refunded",
      label: "Refunded",
      detail: "The buyer won the dispute; funds returned.",
      state: "done",
    });
    return steps;
  }

  if (settled) {
    steps.push({
      id: "settled",
      label: "Deal settled",
      detail: "All milestones released. The holdback follows the post-completion window.",
      state: "done",
    });

    // 6. Holdback - post-completion window, then release (or claw back).
    const windowEndsAt =
      snap.settledAt !== "0" ? Number(snap.settledAt) + Number(snap.postCompletionWindowSec) : 0;
    if (snap.postDisputed) {
      steps.push({
        id: "holdback",
        label: "Post-completion dispute",
        detail: "The holdback is frozen while the dispute resolves.",
        state: "active",
      });
    } else if (snap.holdbackReleased) {
      steps.push({
        id: "holdback",
        label: "Holdback released",
        detail: "The post-completion window closed; the holdback was released.",
        state: "done",
      });
    } else if (windowEndsAt > 0 && nowSec >= windowEndsAt) {
      steps.push({
        id: "holdback",
        label: "Holdback ready to release",
        detail: "The window has passed. Anyone can release the holdback to the seller.",
        state: "active",
      });
    } else {
      steps.push({
        id: "holdback",
        label: "Holdback held",
        detail: "Held for the post-completion window; either party may dispute within it.",
        state: "pending",
      });
    }
  }

  return steps;
}

/// Which actions the connected party may take right now. Pure: derived from the same
/// snapshot. `role` is "buyer" | "seller" | "other" (the connected address vs. parties).
export type DealAction =
  | "approve-milestone"
  | "auto-release"
  | "raise-dispute"
  | "release-holdback"
  | "raise-post-dispute";

export function availableActions(snap: DealSnapshot, role: "buyer" | "seller" | "other", nowSec: number): DealAction[] {
  const actions: DealAction[] = [];
  if (snap.status === 1) {
    if (role === "buyer") actions.push("approve-milestone");
    if (snap.autoReleaseAt !== "0" && nowSec >= Number(snap.autoReleaseAt)) {
      actions.push("auto-release"); // anyone may trigger after the window lapses
    }
    if (role === "buyer" || role === "seller") actions.push("raise-dispute");
  }
  if (snap.status === 3 && !snap.postDisputed && !snap.holdbackReleased) {
    const windowEndsAt =
      snap.settledAt !== "0" ? Number(snap.settledAt) + Number(snap.postCompletionWindowSec) : 0;
    if (windowEndsAt > 0 && nowSec >= windowEndsAt) actions.push("release-holdback");
    if (role === "buyer" || role === "seller") actions.push("raise-post-dispute");
  }
  return actions;
}

/// Handover code for physical handover: a short, human-readable code derived from the
/// agreement id. Deterministic - the same deal always shows the same code, so buyer
/// and seller can match it out-of-band. Display-only; the chain remains the source of
/// truth for release (this code never moves money by itself).
export function handoverCode(agreementId: string): string {
  // FNV-1a over the id → 8 hex chars → grouped 4+4, uppercased for readability.
  let h = 0x811c9dc5;
  for (let i = 0; i < agreementId.length; i += 1) {
    h ^= agreementId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const hex = h.toString(16).padStart(8, "0").toUpperCase();
  return `${hex.slice(0, 4)}-${hex.slice(4)}`;
}
