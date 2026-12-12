/// Ambient brand wash: three slow-drifting colour blobs (terracotta, gold,
/// ember) behind page content. Purely decorative — pointer-events none,
/// CSS animations only, respects prefers-reduced-motion via globals.css.
export function AuroraBackground() {
  return (
    <>
      <div className="aurora-blob aurora-blob-1" aria-hidden="true" />
      <div className="aurora-blob aurora-blob-2" aria-hidden="true" />
      <div className="aurora-blob aurora-blob-3" aria-hidden="true" />
    </>
  );
}