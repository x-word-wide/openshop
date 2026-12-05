import { forwardRef, type InputHTMLAttributes } from "react";

/// Text input: 8px radius (radius lock), mono for money/ids, accent focus ring.
export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(({ className = "", ...props }, ref) => (
  <input
    ref={ref}
    className={`h-9 w-full rounded-lg border border-line bg-surface px-3 font-mono text-sm text-ink placeholder:text-ink-2 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30 ${className}`}
    {...props}
  />
));
Input.displayName = "Input";

/// Labelled field wrapper.
export function Field({
  label,
  children,
  className = "",
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-1 block text-ink-2">{label}</span>
      {children}
    </label>
  );
}
