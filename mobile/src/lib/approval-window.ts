import { useSyncExternalStore } from "react";

export interface ApprovalWindow {
  hasExpiry: boolean;
  remainingMs: number | null;
  expired: boolean;
  label: string | null;
}

// Shared 1-second clock. One interval drives every approval countdown on screen;
// it stops when no component is subscribed.
let currentNow = Date.now();
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  if (!timer) {
    currentNow = Date.now();
    timer = setInterval(() => {
      currentNow = Date.now();
      for (const listener of listeners) listener();
    }, 1000);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

function noopSubscribe(): () => void {
  return () => {};
}

function getSnapshot(): number {
  return currentNow;
}

/// Live countdown for a pending-approval window (`expiresAt` ISO timestamp).
/// Ticks once a second; returns `expired: true` at zero so the approval card can
/// switch to the "expired — ask your AI to prepare it again" state.
export function useApprovalWindow(expiresAt?: string | null): ApprovalWindow {
  const hasExpiry = Boolean(expiresAt) && Number.isFinite(Date.parse(expiresAt!));
  const now = useSyncExternalStore(hasExpiry ? subscribe : noopSubscribe, getSnapshot, getSnapshot);

  if (!hasExpiry) {
    return { hasExpiry: false, remainingMs: null, expired: false, label: null };
  }
  const expiresMs = Date.parse(expiresAt!);
  const remainingMs = Math.max(0, expiresMs - now);
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return {
    hasExpiry: true,
    remainingMs,
    expired: remainingMs === 0,
    label: `${minutes}:${String(seconds).padStart(2, "0")}`,
  };
}
