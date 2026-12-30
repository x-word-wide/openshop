import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

const baseControl =
  "rounded-xl border border-line bg-surface/90 px-3.5 text-sm text-ink shadow-[inset_0_1px_2px_rgb(34_30_26_/_0.03)] transition-[border-color,box-shadow,background-color] duration-150 placeholder:text-ink-2/70 hover:border-ink/20 focus:border-accent focus:bg-surface focus:outline-none focus:ring-4 focus:ring-accent/12 disabled:cursor-not-allowed disabled:opacity-55";

/// Default to full width unless the caller supplies its own `w-*` utility, so
/// fixed-width inputs (e.g. `w-28`) are never overridden by a conflicting class.
function defaultWidth(className: string): string {
  return /(?:^|\s)w-/.test(className) ? "" : "w-full";
}

/// Text input: 12px radius, warm surface, accent focus halo. Mono for money/ids.
export const Input = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(({ className = "", ...props }, ref) => (
  <input
    ref={ref}
    className={`${baseControl} ${defaultWidth(className)} h-10 font-mono ${className}`}
    {...props}
  />
));
Input.displayName = "Input";

/// Styled native select with a custom chevron (keeps native keyboard behaviour).
export const Select = forwardRef<
  HTMLSelectElement,
  SelectHTMLAttributes<HTMLSelectElement>
>(({ className = "", children, ...props }, ref) => (
  <select
    ref={ref}
    className={`field-select font-sans ${className}`}
    {...props}
  >
    {children}
  </select>
));
Select.displayName = "Select";

/// Multi-line input.
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className = "", ...props }, ref) => (
  <textarea
    ref={ref}
    className={`${baseControl} ${defaultWidth(className)} min-h-[76px] resize-y py-2.5 leading-relaxed ${className}`}
    {...props}
  />
));
Textarea.displayName = "Textarea";

/// Labelled field wrapper with optional hint / validation message.
export function Field({
  label,
  children,
  hint,
  error,
  className = "",
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
}) {
  return (
    <label className={`block text-sm ${className}`}>
      <span className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-ink-2">
        <span>{label}</span>
        {hint && <span className="font-normal text-ink-2/80">{hint}</span>}
      </span>
      {children}
      {error && (
        <span role="alert" className="mt-1.5 block text-xs text-negative">
          {error}
        </span>
      )}
    </label>
  );
}
