import NewDealFromAgent from "@/components/NewDealFromAgent";

/// Standalone landing page for an agent-issued sign link (`docs/AGENT.md`). Public deal
/// terms live in the URL hash; signing happens in the user's own wallet.
export default function Page() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-2xl px-4 py-8 sm:py-12">
      <NewDealFromAgent />
    </main>
  );
}
