import type { HTMLAttributes } from "react";

/// Panel: 1px `line` border, 12px radius, `surface` fill. No card-in-card stacking.
export function Card({ className = "", ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <section
      className={`rounded-xl border border-line bg-surface ${className}`}
      {...props}
    />
  );
}

/// Card header: uppercase section label + optional right action.
export function CardHeader({
  title,
  action,
  className = "",
}: {
  title: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 ${className}`}>
      <h2 className="text-xs font-medium uppercase tracking-wide text-ink-2">
        {title}
      </h2>
      {action}
    </div>
  );
}
