import type { ReactNode } from "react";
import {
  CheckCircle,
  Lock,
  Clock,
  Warning,
  Pause,
  ShieldCheck,
} from "@phosphor-icons/react";

type Tone = "positive" | "warning" | "negative" | "neutral";

const toneClass: Record<Tone, string> = {
  positive: "border-positive/25 bg-positive/10 text-positive",
  warning: "border-warning/25 bg-warning/10 text-warning",
  negative: "border-negative/25 bg-negative/10 text-negative",
  neutral: "border-line bg-surface-2/80 text-ink-2",
};

export type StatusIcon = "verified" | "lock" | "clock" | "warning" | "pause";

const iconFor: Record<StatusIcon, ReactNode> = {
  verified: <ShieldCheck size={13} weight="bold" />,
  lock: <Lock size={13} weight="bold" />,
  clock: <Clock size={13} weight="bold" />,
  warning: <Warning size={13} weight="bold" />,
  pause: <Pause size={13} weight="bold" />,
};

/// StatusPill - status is never colour-only: icon + text + token colour (UI §4.2).
export function StatusPill({
  icon,
  tone = "neutral",
  children,
}: {
  icon?: StatusIcon;
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none tracking-[0.01em] ${toneClass[tone]}`}
    >
      {icon ? iconFor[icon] : <CheckCircle size={13} weight="bold" />}
      {children}
    </span>
  );
}
