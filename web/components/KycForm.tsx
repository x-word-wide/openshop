"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ShieldCheck, Warning } from "@phosphor-icons/react";
import { initiateKyc } from "@/lib/kyc";
import { useChain } from "@/lib/useChain";
import { errorText } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Input";
import { StatusPill } from "@/components/ui/StatusPill";

/// KYC initiation form — collects BVN + date of birth + gender, submits to Anchor.
/// Submitting only starts verification: the account is not labelled verified until the
/// KYCRegistry records it on-chain. The raw BVN is sent to the KYC service and only a
/// hash/commitment is written on-chain.
export default function KycForm() {
  const { account, isConnected } = useChain();
  const [bvn, setBvn] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"Male" | "Female">("Male");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const minDob = "1900-01-01";

  const validation = !isConnected
    ? "Connect your wallet to submit KYC."
    : !/^\d{11}$/.test(bvn)
      ? "Enter your 11-digit BVN."
      : !dateOfBirth
        ? "Enter your date of birth."
        : dateOfBirth < minDob || dateOfBirth > today
          ? "Enter a valid date of birth."
          : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) {
      const msg = "Connect your wallet first.";
      setError(msg);
      toast.error(msg);
      return;
    }
    if (validation) {
      setError(validation);
      toast.error(validation);
      return;
    }

    setBusy(true);
    setError(null);
    setSuccess(null);

    try {
      const result = await initiateKyc({
        bvn,
        dateOfBirth,
        gender,
        account,
      });
      const message = result.message ?? "KYC submitted — verification is pending with Anchor.";
      setSuccess(message);
      toast.success("KYC submitted", {
        description: "Verification stays pending until the KYC registry records it on-chain.",
      });
      setBvn("");
      setDateOfBirth("");
    } catch (err) {
      const msg = errorText(err, "KYC initiation failed");
      setError(msg);
      toast.error("KYC submission failed", { description: msg });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <CardHeader
        title="Verify your identity"
        action={<StatusPill icon="clock" tone="neutral">Not verified on-chain</StatusPill>}
      />
      <p className="mt-1 text-sm leading-relaxed text-ink-2">
        Submit your BVN for KYC verification. The raw number never touches the blockchain —
        the KYC service hashes/commits it, and the registry records the result on-chain.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
        <Field label="BVN" hint="11 digits">
          <Input
            value={bvn}
            onChange={(e) => {
              setBvn(e.target.value.replace(/\D/g, "").slice(0, 11));
              setError(null);
            }}
            placeholder="12345678901"
            inputMode="numeric"
            autoComplete="off"
            maxLength={11}
            aria-label="BVN (11 digits)"
          />
        </Field>

        <Field label="Date of birth">
          <Input
            type="date"
            value={dateOfBirth}
            min={minDob}
            max={today}
            onChange={(e) => {
              setDateOfBirth(e.target.value);
              setError(null);
            }}
            aria-label="Date of birth"
          />
        </Field>

        <Field label="Gender">
          <Select
            value={gender}
            onChange={(e) => setGender(e.target.value as "Male" | "Female")}
            aria-label="Gender"
          >
            <option value="Male">Male</option>
            <option value="Female">Female</option>
          </Select>
        </Field>

        {error && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-xl border border-negative/25 bg-negative/5 px-3 py-2 text-xs text-negative"
          >
            <Warning size={14} className="mt-0.5 shrink-0" /> {error}
          </p>
        )}
        {success && (
          <p
            role="status"
            className="flex items-start gap-1.5 rounded-xl border border-positive/25 bg-positive/5 px-3 py-2 text-xs text-positive"
          >
            <ShieldCheck size={14} className="mt-0.5 shrink-0" /> {success}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" variant="brand" disabled={busy || !isConnected || Boolean(validation)}>
            {busy ? "Submitting…" : "Submit for verification"}
          </Button>
          {!isConnected && (
            <span className="text-xs text-ink-2">Connect your wallet to submit KYC.</span>
          )}
        </div>
      </form>
    </Card>
  );
}
