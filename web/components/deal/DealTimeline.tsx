"use client";

import type { TimelineStep } from "@/lib/deal-timeline";

const STATE_STYLES: Record<TimelineStep["state"], { dot: string; label: string }> = {
  done: { dot: "bg-positive", label: "text-ink-2" },
  active: { dot: "bg-accent animate-pulse", label: "text-ink" },
  pending: { dot: "bg-line", label: "text-ink-2" },
  blocked: { dot: "bg-negative/40", label: "text-ink-2" },
};

/// DealTimeline — vertical timeline of a deal's lifecycle. Every step is derived from
/// on-chain state (see lib/deal-timeline.ts); nothing here is optimistic.
export function DealTimeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="relative space-y-0">
      {steps.map((step, i) => {
        const style = STATE_STYLES[step.state];
        const last = i === steps.length - 1;
        return (
          <li key={step.id} className="relative flex gap-3 pb-5 last:pb-0">
            {/* rail */}
            {!last && (
              <span
                aria-hidden
                className="absolute left-[5px] top-4 h-full w-px bg-line"
              />
            )}
            {/* dot */}
            <span
              aria-hidden
              className={`relative mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full ${style.dot}`}
            />
            <div className="min-w-0">
              <p className={`text-sm font-medium ${style.label}`}>{step.label}</p>
              <p className="mt-0.5 text-xs leading-snug text-ink-2">{step.detail}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
