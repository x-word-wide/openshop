import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found · BuyChat",
  description: "This page does not exist. Head back to the shop or your wallet.",
};

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col items-center justify-center px-4 py-16 text-center sm:px-6">
      <p className="eyebrow">404</p>
      <h1 className="display-title mt-3 text-4xl text-ink sm:text-5xl">
        This page took a wrong turn
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-2 sm:text-base">
        The page you&rsquo;re looking for doesn&rsquo;t exist or has moved. Your
        Your deals and wallet are fine. Head back to the shop to pick up where you
        left off.
      </p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Link
          href="/"
          className="btn-brand inline-flex min-h-11 items-center rounded-xl px-5 py-2.5 text-sm font-semibold"
        >
          Back to shop
        </Link>
        <Link
          href="/wallet"
          className="inline-flex min-h-11 items-center rounded-xl border border-line bg-surface/80 px-5 py-2.5 text-sm font-semibold text-ink shadow-[var(--shadow-card)] transition-colors hover:border-accent/30"
        >
          Open wallet
        </Link>
      </div>
    </main>
  );
}
