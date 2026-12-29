"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { decodeEventLog, type Address, type Hex } from "viem";
import { rentalAbi, CONTRACTS, isDeployed, EMPTY_BYTES32, ZERO_ADDRESS } from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { formatNaira } from "@/lib/money-format";
import { hashText, hashCode, codeToBytes32 } from "@/lib/hash";
import { parseAddress, parseWholeNumber, parseNairaKobo, errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Input";
import { StatusPill, type StatusIcon } from "@/components/ui/StatusPill";
import { MoneyState, phaseOfStatus } from "@/components/ui/MoneyState";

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

  const [renter, setRenter] = useState("");
  const [category, setCategory] = useState(1); // Gear
  const [tier, setTier] = useState(0); // Daily
  const [feeNaira, setFeeNaira] = useState("");
  const [depositNaira, setDepositNaira] = useState("");
  const [lateNaira, setLateNaira] = useState("");
  const [days, setDays] = useState("3");
  const [pickCode, setPickCode] = useState("");
  const [returnCode, setReturnCode] = useState("");
  const [insurance, setInsurance] = useState(false);
  const [assetId, setAssetId] = useState("camera-a7m3");

  const [bookingId, setBookingId] = useState<Hex | null>(null);
  const [booking, setBooking] = useState<BookingView | null>(null);
  const [pickupInput, setPickupInput] = useState("");
  const [returnInput, setReturnInput] = useState("");
  const [inspectLate, setInspectLate] = useState(false);
  const [inspectDamage, setInspectDamage] = useState("0");

  const parsed = useMemo(() => {
    return {
      renterAddr: parseAddress(renter),
      fee: parseNairaKobo(feeNaira),
      deposit: parseNairaKobo(depositNaira),
      late: lateNaira.trim() === "0" ? 0n : parseNairaKobo(lateNaira),
      days: parseWholeNumber(days, { min: 1, max: 365 }),
      damage: inspectDamage.trim() === "0" ? 0n : parseNairaKobo(inspectDamage),
    };
  }, [renter, feeNaira, depositNaira, lateNaira, days, inspectDamage]);

  const formError = !isConnected
    ? "Connect a wallet to create a booking."
    : !parsed.renterAddr
      ? "Enter a valid renter address."
      : account && parsed.renterAddr.toLowerCase() === account.toLowerCase()
        ? "Renter cannot be your own address."
        : !parsed.fee
          ? "Enter a rental fee in NGN."
          : !parsed.deposit
            ? "Enter a refundable deposit in NGN."
            : parsed.late === null
              ? "Late fee must be a NGN amount (0 allowed)."
              : parsed.days === null
                ? "Duration must be 1–365 days."
                : pickCode.trim().length < 4
                  ? "Pickup code needs at least 4 characters."
                  : returnCode.trim().length < 4
                    ? "Return code needs at least 4 characters."
                    : pickCode.trim() === returnCode.trim()
                      ? "Pickup and return codes must differ."
                      : !assetId.trim()
                        ? "Give the asset a label (hashed on-chain)."
                        : null;

  function need(): boolean {
    if (!ready) {
      setError("Connect a wallet first.");
      toast.error("Connect a wallet first.");
      return false;
    }
    return true;
  }

  function fail(msg: string) {
    setError(msg);
    toast.error(msg);
  }

  async function createBooking() {
    if (!need() || !account) return;
    if (formError || !parsed.renterAddr || !parsed.fee || !parsed.deposit || parsed.late === null || parsed.days === null) {
      fail(formError ?? "Check the booking terms.");
      return;
    }
    setBusy(true); setError(null);
    try {
      const now = BigInt(Math.floor(Date.now() / 1000));
      const end = now + parsed.days * 86400n;
      const hash = await walletClient!.writeContract({
        address: CONTRACTS.rental,
        abi: rentalAbi,
        functionName: "createBooking",
        account: account as Address,
        args: [
          account as Address, parsed.renterAddr, category, tier,
          parsed.fee, parsed.deposit, parsed.late,
          now, end,
          hashCode(pickCode), hashCode(returnCode),
          EMPTY_BYTES32,
          hashText(category === 0 ? "apartment address" : ""),
          hashText(category === 1 ? "excellent" : ""),
          EMPTY_BYTES32,
          insurance, hashText(assetId),
        ],
      });
      const receipt = await publicClient!.waitForTransactionReceipt({ hash });
      let created: Hex | null = null;
      for (const log of receipt.logs) {
        try {
          const d = decodeEventLog({ abi: rentalAbi, data: log.data, topics: log.topics });
          if (d.eventName === "BookingCreated") {
            created = (d.args as unknown as { bookingId: Hex }).bookingId;
            break;
          }
        } catch { /* not this log */ }
      }
      if (created) {
        setBookingId(created);
        await loadBooking(created);
        toast.success("Booking created on-chain", {
          description: "No money has moved yet — funding is a separate step.",
        });
      }
    } catch (e: any) {
      fail(errorText(e, "createBooking failed"));
    } finally { setBusy(false); }
  }

  async function loadBooking(id: Hex) {
    if (!publicClient) return;
    try {
      const b = await publicClient.readContract({ address: CONTRACTS.rental, abi: rentalAbi, functionName: "getBooking", args: [id] }) as unknown as BookingView;
      setBooking(b);
    } catch (e: any) { fail(errorText(e, "read failed")); }
  }

  async function act(fn: string, args: unknown[], label: string) {
    if (!need() || !bookingId) return;
    setBusy(true); setError(null);
    try {
      const hash = await walletClient!.writeContract({ address: CONTRACTS.rental, abi: rentalAbi, functionName: fn, account: account as Address, args: [bookingId, ...args] as never[] });
      await publicClient!.waitForTransactionReceipt({ hash });
      await loadBooking(bookingId);
      toast.success(`${label} confirmed on-chain`);
    } catch (e: any) { fail(errorText(e, `${fn} failed`)); } finally { setBusy(false); }
  }

  const deployed = isDeployed(CONTRACTS.rental);
  const meta = booking ? statusMeta(booking.status) : null;
  const isOwner = Boolean(account && booking && account.toLowerCase() === booking.owner.toLowerCase());
  const isRenter = Boolean(account && booking && account.toLowerCase() === booking.renter.toLowerCase());

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-xl border border-negative/30 bg-negative/5 px-3.5 py-2.5 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-warning">
          RentalVault is not deployed — set NEXT_PUBLIC_RENTAL to enable this surface.
        </p>
      )}

      <Card className="p-5">
        <CardHeader title="New booking" subtitle="Two-code pickup/return · refundable deposit · inspection split" />
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Renter address">
            <Input aria-label="Renter address" value={renter} onChange={(e) => setRenter(e.target.value)} placeholder="0x…" spellCheck={false} />
          </Field>
          <Field label="Asset (hashed on-chain)">
            <Input value={assetId} onChange={(e) => setAssetId(e.target.value)} placeholder="camera-a7m3" />
          </Field>
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(Number(e.target.value))}>
              {CATEGORY.map((c, i) => <option key={c} value={i}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Pricing tier">
            <Select value={tier} onChange={(e) => setTier(Number(e.target.value))}>
              {TIER.map((t, i) => <option key={t} value={i}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Rental fee (NGN)">
            <Input aria-label="Rental fee (NGN)" value={feeNaira} onChange={(e) => setFeeNaira(e.target.value)} inputMode="decimal" placeholder="12000" />
          </Field>
          <Field label="Deposit (NGN)" hint="refundable">
            <Input aria-label="Deposit (NGN)" value={depositNaira} onChange={(e) => setDepositNaira(e.target.value)} inputMode="decimal" placeholder="40000" />
          </Field>
          <Field label="Late fee (NGN)" hint="0 allowed">
            <Input aria-label="Late fee (NGN)" value={lateNaira} onChange={(e) => setLateNaira(e.target.value)} inputMode="decimal" placeholder="2000" />
          </Field>
          <Field label="Duration (days)">
            <Input aria-label="Duration (days)" value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" />
          </Field>
          <Field label="Pickup code" hint="hashed on-chain">
            <Input value={pickCode} onChange={(e) => setPickCode(e.target.value)} placeholder="PICK-4821" autoComplete="off" />
          </Field>
          <Field label="Return code" hint="hashed on-chain">
            <Input value={returnCode} onChange={(e) => setReturnCode(e.target.value)} placeholder="RTRN-9033" autoComplete="off" />
          </Field>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={insurance} onChange={(e) => setInsurance(e.target.checked)} className="h-4 w-4 rounded border-line text-accent" />
          Gear insurance
        </label>
        {formError && (isConnected || renter || feeNaira) && (
          <p className="mt-3 text-xs text-ink-2">{formError}</p>
        )}
        <Button onClick={createBooking} disabled={busy || !isConnected || !deployed} className="mt-4">
          {busy ? "Signing…" : "Create booking"}
        </Button>
      </Card>

      {bookingId && booking && meta && (
        <Card className="p-5">
          <CardHeader title="Booking" action={<StatusPill icon={meta.icon} tone={meta.tone}>{meta.label}</StatusPill>} />
          <p className="mt-2 break-all font-mono text-xs text-ink-2">{bookingId}</p>
          <div className="mt-4">
            <MoneyState
              phase={phaseOfStatus(booking.status, booking.fundedAmount > 0n && booking.status >= 7 ? booking.fundedAmount : 0n)}
              fundedAmount={booking.fundedAmount}
              releasedAmount={0n}
            />
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div><dt className="text-xs text-ink-2">Rental fee</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.rentalFee)}</dd></div>
            <div><dt className="text-xs text-ink-2">Deposit</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.depositAmount)}</dd></div>
            <div><dt className="text-xs text-ink-2">Late fee</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.lateFee)}</dd></div>
            <div><dt className="text-xs text-ink-2">Funded</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.fundedAmount)}</dd></div>
            <div><dt className="text-xs text-ink-2">Owner damages</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.ownerDamages)}</dd></div>
            <div><dt className="text-xs text-ink-2">Deposit return</dt><dd className="mt-1 font-mono text-sm tabular-nums">{formatNaira(booking.renterDepositReturn)}</dd></div>
          </dl>

          <p className="mt-3 text-xs text-positive">
            You are {isOwner ? "the owner" : isRenter ? "the renter" : "an observer"} on this booking.
          </p>

          <div className="mt-4 flex flex-wrap items-end gap-2">
            {booking.status === 1 && (
              <>
                <Button size="sm" variant="positive" onClick={() => act("approve", [], "Approval")} disabled={busy || !isOwner} title={!isOwner ? "Owner only" : undefined}>Approve</Button>
                <Button size="sm" variant="danger" onClick={() => act("reject", [], "Rejection")} disabled={busy || !isOwner} title={!isOwner ? "Owner only" : undefined}>Reject</Button>
              </>
            )}
            {booking.status === 2 && <Button size="sm" onClick={() => act("fund", [], "Funding")} disabled={busy || !isRenter} title={!isRenter ? "Renter only" : undefined}>Fund</Button>}
            {booking.status === 4 && (
              <>
                <Field label="Pickup code"><Input value={pickupInput} onChange={(e) => setPickupInput(e.target.value)} autoComplete="off" /></Field>
                <Button size="sm" variant="positive" onClick={() => act("pickup", [codeToBytes32(pickupInput)], "Pickup")} disabled={busy || pickupInput.trim().length < 4} title={pickupInput.trim().length < 4 ? "Enter the pickup code" : undefined}>Pickup</Button>
              </>
            )}
            {booking.status === 5 && (
              <>
                <Field label="Return code"><Input value={returnInput} onChange={(e) => setReturnInput(e.target.value)} autoComplete="off" /></Field>
                <Button size="sm" onClick={() => act("returnAsset", [codeToBytes32(returnInput)], "Return")} disabled={busy || returnInput.trim().length < 4} title={returnInput.trim().length < 4 ? "Enter the return code" : undefined}>Return</Button>
              </>
            )}
            {booking.status === 6 && (
              <>
                <label className="flex items-center gap-2 self-center text-sm text-ink-2">
                  <input type="checkbox" checked={inspectLate} onChange={(e) => setInspectLate(e.target.checked)} className="h-4 w-4 rounded border-line text-accent" />
                  Late
                </label>
                <Field label="Damage (NGN)" error={parsed.damage === null ? "Invalid amount" : null}>
                  <Input value={inspectDamage} onChange={(e) => setInspectDamage(e.target.value)} inputMode="decimal" />
                </Field>
                <Button size="sm" variant="positive" onClick={() => act("inspect", [inspectLate, parsed.damage ?? 0n], "Inspection")} disabled={busy || !isOwner || parsed.damage === null} title={!isOwner ? "Owner only" : undefined}>Inspect</Button>
              </>
            )}
            {(booking.status === 5 || booking.status === 6) && (
              <Button size="sm" variant="danger" onClick={() => act("raiseDispute", [], "Dispute")} disabled={busy || (!isOwner && !isRenter)}>Dispute</Button>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
