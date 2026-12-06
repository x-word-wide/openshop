/// Segmented control — sub-navigation within a surface. One active segment; labels never wrap.
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className = "",
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (t: T) => void;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex flex-wrap gap-0.5 rounded-lg border border-line bg-surface p-0.5 ${className}`}
    >
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
            value === o.id ? "bg-surface-2 text-ink" : "text-ink-2 hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
