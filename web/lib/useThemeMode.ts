"use client";

import { useEffect, useState } from "react";

export type ThemeMode = "light" | "dark";

/// Read the theme attribute set by the pre-hydration script (layout.tsx).
export function currentTheme(): ThemeMode {
  if (typeof document === "undefined") return "light";
  return document.documentElement.getAttribute("data-theme") === "dark"
    ? "dark"
    : "light";
}

/// Apply a theme to <html> and persist it. The inline script in layout.tsx reads the
/// same key before first paint, so reloads never flash the wrong palette.
export function applyTheme(next: ThemeMode) {
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem("openshop-theme", next);
  } catch {
    /* private mode / storage disabled */
  }
}

/// Reactive theme mode shared by the toggle, wallet modal, toaster and 3D backdrop.
/// Every consumer observes `data-theme` on <html>, so changing it anywhere updates all.
export function useThemeMode() {
  const [theme, setTheme] = useState<ThemeMode>("light");

  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  return theme;
}
