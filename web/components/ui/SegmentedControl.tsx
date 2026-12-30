"use client";

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { motion, useReducedMotion } from "framer-motion";

/// Segmented control - sub-navigation within a surface. One active segment; labels never
/// wrap. Horizontally scrolls on narrow screens instead of breaking the layout.
/// Keyboard: roving tabindex with ←/→/Home/End (automatic activation, per the tabs pattern),
/// and the active segment is scrolled into view inside the rail on small screens.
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
  const id = useId();
  const reduce = useReducedMotion();
  const railRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [fadeRight, setFadeRight] = useState(false);

  const activeIndex = options.findIndex((o) => o.id === value);

  // Show a soft edge cue when more tabs sit off-screen on a narrow viewport.
  const measure = useCallback(() => {
    const rail = railRef.current;
    if (!rail) return;
    setFadeRight(rail.scrollWidth - rail.scrollLeft - rail.clientWidth > 4);
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  // Keep the active segment visible when the rail scrolls (mobile, deep links,
  // back-button). Scrolls only the rail itself, never the page.
  useEffect(() => {
    const rail = railRef.current;
    const btn = btnRefs.current[activeIndex];
    if (!rail || !btn || rail.scrollWidth <= rail.clientWidth) return;
    rail.scrollTo({
      left: btn.offsetLeft - rail.clientWidth / 2 + btn.clientWidth / 2,
      behavior: reduce ? "auto" : "smooth",
    });
  }, [activeIndex, reduce]);

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, idx: number) {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + options.length) % options.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = options.length - 1;
    if (next == null) return;
    e.preventDefault();
    onChange(options[next].id);
    btnRefs.current[next]?.focus();
  }

  return (
    <div className="relative inline-flex max-w-full">
    <div
      ref={railRef}
      role="tablist"
      aria-label="Section"
      onScroll={measure}
      className={`no-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-line bg-surface/75 p-1 shadow-[var(--shadow-card)] backdrop-blur-xl ${className}`}
    >
      {options.map((o, idx) => {
        const active = value === o.id;
        return (
          <button
            key={o.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(o.id)}
            onKeyDown={(e) => onKeyDown(e, idx)}
            className={`relative shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px] font-semibold tracking-[-0.01em] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              active ? "text-ink" : "text-ink-2 hover:text-ink"
            }`}
          >
            {active && (
              <motion.span
                layoutId={`segment-pill-${id}`}
                className="absolute inset-0 rounded-xl border border-line bg-surface shadow-[0_2px_10px_-2px_rgb(34_30_26_/_0.14)]"
                transition={
                  reduce
                    ? { duration: 0 }
                    : { type: "spring", stiffness: 460, damping: 34 }
                }
              />
            )}
            <span className="relative z-10">{o.label}</span>
          </button>
        );
      })}
    </div>
      {fadeRight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-1 right-1 w-8 rounded-r-xl bg-gradient-to-l from-surface to-transparent"
        />
      )}
    </div>
  );
}
