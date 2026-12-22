"use client";

import { useState } from "react";
import { initiateKyc } from "@/lib/kyc";
import { useChain } from "@/lib/useChain";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";

/// KYC initiation form — collects BVN + date of birth + gender, submits to Anchor.
export default function KycForm() {
  const { account } = useChain();
  const [bvn, setBvn] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState<"Male" | "Female">("Male");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!account) {
      setError("Connect your wallet first");
      return;
    }
    if (!/^\d{11}$/.test(bvn)) {
      setError("BVN must be 11 digits");
      return;
    }
    if (!dateOfBirth) {
      setError("Date of birth required");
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
      setSuccess(result.message ?? "KYC initiated successfully");
      setBvn("");
      setDateOfBirth("");
    } catch (err: any) {
      setError(err?.message ?? "KYC initiation failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="p-5">
      <CardHeader title="Verify your identity" />
      <p className="mt-1 text-sm text-ink-2">
        Submit your BVN for KYC verification. Your BVN is hashed on-chain — the
        raw number never touches the blockchain.
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <Field label="BVN (11 digits)">
          <Input
            value={bvn}
            onChange={(e) => setBvn(e.target.value.replace(/\D/g, "").slice(0, 11))}
            placeholder="12345678901"
            maxLength={11}
          />
        </Field>

        <Field label="Date of birth">
          <Input
            type="date"
            value={dateOfBirth}
            onChange={(e) => setDateOfBirth(e.target.value)}
          />
        </Field>

        <Field label="Gender">
          <select
            value={gender}
            onChange={(e) => setGender(e.target.value as "Male" | "Female")}
            className="w-full rounded-lg border border-line bg-surface-1 px-3 py-2 text-sm"
          >
            <option value="Male">Male</option>
            <option value="Female">Female</option>
          </select>
        </Field>

        {error && <p className="text-sm text-negative">{error}</p>}
        {success && <p className="text-sm text-positive">{success}</p>}

        <Button type="submit" disabled={busy || !account}>
          {busy ? "Submitting..." : "Submit for verification"}
        </Button>
      </form>

      {!account && (
        <p className="mt-2 text-xs text-ink-2">
          Connect your wallet to submit KYC
        </p>
      )}
    </Card>
  );
}