"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

const ThreeBackground = dynamic(() => import("@/components/ThreeBackground"), {
  ssr: false,
  loading: () => null,
});

/// Ambient brand atmosphere behind the app: warm CSS light wash plus a client-only
/// Three.js scene (pointer-reactive rings, floating kobo and dust in terracotta and
/// Naija gold). Purely decorative - pointer-events none, aria-hidden, renders a single
/// static frame when the visitor prefers reduced motion, and degrades to the CSS wash
/// if WebGL is unavailable.
export function AuroraBackground() {
  // Purely decorative: hold the Three.js chunk until after first paint so it
  // never competes with the initial JS download.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 1500);
    return () => window.clearTimeout(id);
  }, []);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(176,74,47,0.10),transparent_46%),radial-gradient(ellipse_at_bottom_right,rgba(242,169,0,0.10),transparent_48%)] dark:bg-[radial-gradient(ellipse_at_top_left,rgba(212,120,92,0.16),transparent_46%),radial-gradient(ellipse_at_bottom_right,rgba(240,180,84,0.10),transparent_48%)]" />
      <div className="aurora-blob aurora-blob-1" />
      <div className="aurora-blob aurora-blob-2" />
      <div className="aurora-blob aurora-blob-3" />
      <div className="ambient-grain" />
      {ready && <ThreeBackground />}
    </div>
  );
}
