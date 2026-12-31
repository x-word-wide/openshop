"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAccount, useDisconnect, useSwitchChain } from "wagmi";
import {
  CaretDown,
  Copy,
  Power,
  Warning,
  Wallet,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { CHAIN_ID } from "@/lib/contracts";
import { truncateAddress } from "@/lib/money-format";

const CHAIN_NAME = CHAIN_ID === 84532 ? "Base Sepolia" : "OpenShop Local";

/// Compact connected-wallet control: address, network health, copy, view wallet,
/// and disconnect. Replaces RainbowKit's ConnectButton with the app's own tokens.
export function WalletMenu({ compact = false }: { compact?: boolean }) {
  const { address, chainId, isConnected } = useAccount();
  const { disconnectAsync } = useDisconnect();
  const { switchChainAsync } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!isConnected || !address) return null;

  const wrongChain = chainId !== CHAIN_ID;

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast.success("Wallet address copied");
      setOpen(false);
    } catch {
      toast.error("Could not copy address");
    }
  };

  const onSwitch = async () => {
    setBusy(true);
    try {
      await switchChainAsync({ chainId: CHAIN_ID });
      toast.success(`Switched to ${CHAIN_NAME}`);
      setOpen(false);
    } catch {
      toast.error(`Could not switch to ${CHAIN_NAME}`);
    } finally {
      setBusy(false);
    }
  };

  const onDisconnect = async () => {
    setBusy(true);
    try {
      await disconnectAsync();
      setOpen(false);
      toast.success("Wallet disconnected");
    } catch {
      toast.error("Could not disconnect wallet");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-10 items-center gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
          wrongChain
            ? "border-warning/40 bg-warning/10 text-warning"
            : "border-line bg-surface/80 text-ink hover:border-accent/25"
        }`}
      >
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-accent to-gold text-accent-ink">
          {wrongChain ? <Warning size={14} weight="bold" /> : <Wallet size={14} weight="bold" />}
        </span>
        {compact ? (
          <span className="font-mono tabular-nums">{address.slice(2, 4).toUpperCase()}</span>
        ) : (
          <span className="font-mono tabular-nums">{truncateAddress(address, 4)}</span>
        )}
        {!compact && !wrongChain && <span className="h-1.5 w-1.5 rounded-full bg-positive" />}
        <CaretDown size={12} className={open ? "rotate-180 transition-transform" : "transition-transform"} />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-2 w-64 overflow-hidden rounded-2xl border border-line bg-surface p-1.5 shadow-[var(--shadow-float)]"
        >
          <div className="px-2.5 py-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-2">
              Connected wallet
            </p>
            <p className="mt-1 break-all font-mono text-xs text-ink">{address}</p>
            <p className={`mt-1 text-[11px] ${wrongChain ? "text-warning" : "text-ink-2"}`}>
              {wrongChain ? `Wrong network · expected ${CHAIN_NAME}` : CHAIN_NAME}
            </p>
          </div>

          {wrongChain && (
            <button
              type="button"
              role="menuitem"
              disabled={busy}
              onClick={onSwitch}
              className="flex w-full items-center gap-2 rounded-xl bg-warning/10 px-2.5 py-2 text-left text-xs font-semibold text-warning transition-colors hover:bg-warning/15 disabled:opacity-50"
            >
              <Warning size={15} />
              Switch to {CHAIN_NAME}
            </button>
          )}

          <button
            type="button"
            role="menuitem"
            onClick={onCopy}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-surface-2"
          >
            <Copy size={15} className="text-ink-2" />
            Copy address
          </button>
          <Link
            href="/wallet"
            role="menuitem"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-ink transition-colors hover:bg-surface-2"
          >
            <Wallet size={15} className="text-ink-2" />
            Wallet &amp; activity
          </Link>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={onDisconnect}
            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-negative transition-colors hover:bg-negative/5 disabled:opacity-50"
          >
            <Power size={15} />
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
