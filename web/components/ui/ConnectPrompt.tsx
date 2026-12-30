"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "@phosphor-icons/react";
import { useSignIn } from "@/components/shell/SignInProvider";
import { Button } from "./Button";
import { Card } from "./Card";

/// Shared sign-in prompt for standalone pages (wallet, vendor) that live outside the
/// AppShell header. Opens the same sign-in list as the header button.
export function ConnectPrompt({
  icon,
  title,
  description,
  backHref = "/",
  backLabel = "Back to shop",
}: {
  icon: ReactNode;
  title: string;
  description: string;
  backHref?: string | null;
  backLabel?: string;
}) {
  const { openSignIn } = useSignIn();

  return (
    <Card className="p-8 text-center">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl border border-line bg-surface-2/70 text-ink-2">
        {icon}
      </span>
      <h1 className="mt-4 text-lg font-semibold tracking-[-0.01em] text-ink">{title}</h1>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-ink-2">{description}</p>
      <div className="mt-5 flex justify-center">
        <Button onClick={openSignIn}>Sign in</Button>
      </div>
      {backHref && (
        <Link
          href={backHref}
          className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-ink-2 transition-colors hover:text-ink"
        >
          <ArrowLeft size={13} /> {backLabel}
        </Link>
      )}
    </Card>
  );
}
