"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function Error({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const again = retry ?? reset;

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="display-title mt-3 text-4xl text-ink sm:text-5xl">
        We hit a snag on this page
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-2 sm:text-base">
        The page failed to load, but nothing on-chain has moved — your deals,
        balance and wallet are untouched. Try again, or head back to the shop.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {again && (
          <button
            type="button"
            onClick={() => again()}
            className="btn-brand inline-flex min-h-11 items-center rounded-xl px-5 py-2.5 text-sm font-semibold"
          >
            Try again
          </button>
        )}
        <Link
          href="/"
          className="inline-flex min-h-11 items-center rounded-xl border border-line bg-surface/80 px-5 py-2.5 text-sm font-semibold text-ink shadow-[var(--shadow-card)] transition-colors hover:border-accent/30"
        >
          Back to shop
        </Link>
      </div>
    </main>
  );
}
