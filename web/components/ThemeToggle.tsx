"use client";

import { Moon, Sun } from "@phosphor-icons/react";
import { applyTheme, useThemeMode } from "@/lib/useThemeMode";

/// Light/dark switch. Persists to localStorage and sets `data-theme` on <html>, which
/// swaps the CSS variable palette and updates the 3D backdrop + wallet modal.
export default function ThemeToggle() {
  const theme = useThemeMode();
  const next = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      onClick={() => applyTheme(next)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
      aria-pressed={theme === "dark"}
      className="group relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-line bg-surface/80 text-ink-2 shadow-[var(--shadow-card)] transition-all duration-200 hover:border-accent/25 hover:text-ink active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
    >
      <span
        className={`absolute inset-0 bg-gradient-to-br from-accent/14 to-gold/14 transition-opacity duration-300 ${
          theme === "dark" ? "opacity-100" : "opacity-0 group-hover:opacity-100"
        }`}
      />
      <span className="relative transition-transform duration-300 group-hover:rotate-12">
        {theme === "dark" ? <Sun size={18} weight="duotone" /> : <Moon size={18} weight="duotone" />}
      </span>
    </button>
  );
}
