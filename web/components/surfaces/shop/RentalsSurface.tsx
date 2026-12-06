"use client";

import { useState } from "react";
import { decodeEventLog, type Address, type Hex } from "viem";
import { rentalAbi, CONTRACTS, ZERO_ADDRESS, isDeployed, EMPTY_BYTES32 } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { nairaToKobo, formatNaira } from "@/lib/money-format";
import { hashText, hashCode, codeToBytes32 } from "@/lib/hash";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";

const STATUS = ["NONE", "REQUESTED", "APPROVED", "REJECTED", "FUNDED", "ACTIVE", "INSPECTION", "RETURNED", "RETURNED_LATE", "DISPUTED"] as const;
const CATEGORY = ["Apartment", "Gear", "Other"];
const TIER = ["Daily", "Weekly", "Monthly"];

function statusMeta(s: number): { label: string; icon: StatusIcon; tone: "positive" | "warning" | "negative" | "neutral" } {
  switch (s) {
    case 1: return { label: "Requested", icon: "clock", tone: "warning" };
    case 2: return { label: "Approved", icon: "verified", tone: "positive" };
    case 3: return { label: "Rejected", icon: "warning", tone: "negative" };
    case 4: return { label: "Funded", icon: "lock", tone: "positive" };
    case 5: return { label: "Active", icon: "verified", tone: "positive" };
    case 6: return { label: "Inspection", icon: "clock", tone: "warning" };
    case 7: return { label: "Returned", icon: "verified", tone: "positive" };
    case 8: return { label: "Returned late", icon: "warning", tone: "warning" };
    case 9: return { label: "Disputed", icon: "warning", tone: "negative" };
    default: return { label: "None", icon: "clock", tone: "neutral" };
  }
}

type BookingView = {
  owner: Address; renter: Address; category: number; tier: number;
  rentalFee: bigint; depositAmount: bigint; lateFee: bigint;
  startDate: bigint; endDate: bigint;
  fundedAmount: bigint; ownerFee: bigint; ownerDamages: bigint; renterDepositReturn: bigint;
  insurance: boolean; status: number;
};

/// Rentals (UI §5.7): apartment / gear bookings with two-code pickup/return, deposit and
/// inspection split. Exact address revealed only after both parties accept.
export default function RentalsSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [renter, setRenter] = useState<Address>(ZERO_ADDRESS);
  const [category, setCategory] = useState(1); // Gear
  const [tier, setTier] = useState(0); // Daily
  const [feeNaira, setFeeNaira] = useState("12000");
  const [depositNaira, setDepositNaira] = useState("40000");
  const [lateNaira, setLateNaira] = useState("2000");
  const [days, setDays] = useState("3");
  const [pickCode, setPickCode] = useState("PICK-4821");
  const [returnCode, setReturnCode] = useState("RTRN-9033");
  const [insurance, setInsurance] = useState(false);
  const [assetId, setAssetId] = useState("camera-a7m3");

  const [bookingId, setBookingId] = useState<Hex | null>(null);
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [pickupInput, setPickupInput] = useState("");
  const [returnInput, setReturnInput] = useState("");
  const [inspectLate, setInspectLate] = useState(false);
  const [inspectDamage, setInspectDamage] = useState("0");

  function fail(msg: string) { setError(msg); }
  function need() { if (!ready) { fail("Connect a wallet first."); return false; } return true; }

  async function createBooking() {
    if (!need()) return;
    setBusy(true); setError(null);
    try {
      const now = BigInt(Math.floor(Date.now() / 1000));
      const end = now + BigInt(Number(days) * 86400);
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.rental,
        abi: rentalAbi,
        functionName: "createBooking",
        account: account!,
        args: [
          account!, renter, category, tier,
          nairaToKobo(feeNaira), nairaToKobo(depositNaira), nairaToKobo(lateNaira),
          now, end,
          hashCode(pickCode), hashCode(returnCode),
          EMPTY_BYTES32, hashText(category === 0 ? "apartment address" : ""), hashText(category === 1 ? "excellent" : ""), EMPTY_BYTES32,
          insurance, hashText(assetId),
        ],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: rentalAbi, data: log.data, topics: log.topics });
          if (d.eventName === "BookingCreated") {
            const id = (d.args as unknown as { bookingId: Hex }).bookingId;
            setBookingId(id);
            await loadBooking(id);
            break;
          }
        } catch { /* not this log */ }
      }
    } catch (e: any) { fail(e?.message ?? "createBooking failed"); } finally { setBusy(false); }
  }

  async function loadBooking(id: Hex) {
    if (!publicClient) return;
    try {
      const b = await publicClient.readContract({ address: CONTRACTS.rental, abi: rentalAbi, functionName: "getBooking", args: [id] }) as unknown as BookingView;
      setBooking(b);
    } catch (e: any) { fail(e?.message ?? "read failed"); }
  }

  async function act(fn: string, args: unknown[]) {
    if (!need() || !bookingId) return;
    setBusy(true); setError(null);
    try {
      await walletClient!.writeContract({ address: CONTRACTS.rental, abi: rentalAbi, functionName: fn, account: account!, args: [bookingId, ...args] });
      await loadBooking(bookingId);
    } catch (e: any) { fail(e?.message ?? `${fn} failed`); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.rental);
  const meta = booking ? statusMeta(booking.status) : null;

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          RentalVault is not deployed — set NEXT_PUBLIC_RENTAL to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="New booking" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Renter address">
            <Input value={renter} onChange={(e) => setRenter(e.target.value as Address)} />
          </Field>
          <Field label="Asset (hashed on-chain)">
            <Input value={assetId} onChange={(e) => setAssetId(e.target.value)} />
          </Field>
          <Field label="Category">
            <select value={category} onChange={(e) => setCategory(Number(e.target.value))} className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink">
              {CATEGORY.map((c, i) => <option key={c} value={i}>{c}</option>)}
            </select>
          </Field>
          <Field label="Pricing tier">
            <select value={tier} onChange={(e) => setTier(Number(e.target.value))} className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink">
              {TIER.map((t, i) => <option key={t} value={i}>{t}</option>)}
            </select>
          </Field>
          <Field label="Rental fee (NGN)">
            <Input value={feeNaira} onChange={(e) => setFeeNaira(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Deposit (NGN)">
            <Input value={depositNaira} onChange={(e) => setDepositNaira(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Late fee (NGN)">
            <Input value={lateNaira} onChange={(e) => setLateNaira(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="Duration (days)">
            <Input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Pickup code">
            <Input value={pickCode} onChange={(e) => setPickCode(e.target.value)} />
          </Field>
          <Field label="Return code">
            <Input value={returnCode} onChange={(e) => setReturnCode(e.target.value)} />
          </Field>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={insurance} onChange={(e) => setInsurance(e.target.checked)} className="h-4 w-4 rounded border-line text-accent" />
          Gear insurance
        </label>
        <Button onClick={createBooking} disabled={busy || !isConnected || !deployed} className="mt-4">
          {busy ? "Signing…" : "Create booking"}
        </Button>
      </Card>

      {bookingId && booking && meta && (
        <Card className="p-5">
          <CardHeader title="Booking" action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>} />
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{bookingId}</p>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div><dt className="text-xs text-ink-2">Rental fee</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.rentalFee)}</dd></div>
            <div><dt className="text-xs text-ink-2">Deposit</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.depositAmount)}</dd></div>
            <div><dt className="text-xs text-ink-2">Late fee</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.lateFee)}</dd></div>
            <div><dt className="text-xs text-ink-2">Funded</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.fundedAmount)}</dd></div>
            <div><dt className="text-xs text-ink-2">Owner damages</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.ownerDamages)}</dd></div>
            <div><dt className="text-xs text-ink-2">Deposit return</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.renterDepositReturn)}</dd></div>
          </dl>

          <div className="mt-4 flex flex-wrap gap-2">
            {booking.status === 1 && <Button size="sm" variant="positive" onClick={() => act("approve", [])} disabled={busy}>Approve</Button>}
            {booking.status === 1 && <Button size="sm" variant="danger" onClick={() => act("reject", [])} disabled={busy}>Reject</Button>}
            {booking.status === 2 && <Button size="sm" onClick={() => act("fund", [])} disabled={busy}>Fund</Button>}
            {booking.status === 4 && (
              <div className="flex items-end gap-2">
                <Field label="Pickup code"><Input value={pickupInput} onChange={(e) => setPickupInput(e.target.value)} /></Field>
                <Button size="sm" variant="positive" onClick={() => act("pickup", [codeToBytes32(pickupInput)])} disabled={busy}>Pickup</Button>
              </div>
            )}
            {booking.status === 5 && (
              <div className="flex items-end gap-2">
                <Field label="Return code"><Input value={returnInput} onChange={(e) => setReturnInput(e.target.value)} /></Field>
                <Button size="sm" onClick={() => act("returnAsset", [codeToBytes32(returnInput)])} disabled={busy}>Return</Button>
              </div>
            )}
            {booking.status === 6 && (
              <div className="flex items-end gap-2">
                <label className="flex items-center gap-2 text-sm text-ink-2">
                  <input type="checkbox" checked={inspectLate} onChange={(e) => setInspectLate(e.target.checked)} className="h-4 w-4 rounded border-line text-accent" />
                  Late
                </label>
                <Field label="Damage (NGN)"><Input value={inspectDamage} onChange={(e) => setInspectDamage(e.target.value)} inputMode="decimal" /></Field>
                <Button size="sm" variant="positive" onClick={() => act("inspect", [inspectLate, nairaToKobo(inspectDamage)])} disabled={busy}>Inspect</Button>
              </div>
            )}
            {(booking.status === 5 || booking.status === 6) && (
              <Button size="sm" variant="danger" onClick={() => act("raiseDispute", [])} disabled={busy}>Dispute</Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
