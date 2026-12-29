import type { HTMLAttributes } from "react";

/// Panel: 1px `line` border, 16px radius, warm elevated surface. No card-in-card stacking.
export function Card({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <section
      className={`surface-card rounded-2xl ${className}`}
      {...props}
    />
  );
}

/// Card header: quiet uppercase section label + optional right action / subtitle.
export function CardHeader({
  title,
  action,
  subtitle,
  className = "",
}: {
  title: string;
  action?: React.ReactNode;
  subtitle?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-2">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1 text-sm text-ink-2">{subtitle}</p>
        )}
      </div>
      {action}
    </div>
  );
}
