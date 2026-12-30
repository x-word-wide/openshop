/// Instant loading state for route navigation - mirrors the app shell shape
/// (header, wallet strip, surface tabs, cards) so the swap-in doesn't jump.
export default function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:py-8"
    >
      <span className="sr-only">Loading…</span>
      <div className="skeleton h-16 w-full rounded-2xl" aria-hidden />
      <div className="skeleton mt-4 h-12 w-full rounded-2xl" aria-hidden />
      <div className="skeleton mt-6 h-11 w-64 max-w-full rounded-2xl" aria-hidden />
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
        <div className="skeleton h-52 rounded-2xl" />
        <div className="skeleton h-52 rounded-2xl" />
        <div className="skeleton hidden h-52 rounded-2xl lg:block" />
      </div>
      <div className="skeleton mt-4 hidden h-40 rounded-2xl sm:block" aria-hidden />
    </div>
  );
}
