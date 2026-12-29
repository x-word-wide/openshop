"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { keccak256, toHex, type Address, type Hex } from "viem";
import { ShieldCheck, ArrowsClockwise, Warning } from "@phosphor-icons/react";
import {
  adminRegistryAbi,
  CONTRACTS,
  ZERO_ADDRESS,
  isDeployed,
} from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { errorText, parseAddress } from "@/lib/validate";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Input";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { StatusPill } from "@/components/ui/StatusPill";

// Role constants (must match AdminRegistry.sol)
const SUPER_ADMIN_ROLE = keccak256(toHex("SUPER_ADMIN_ROLE"));
const ADMIN_ROLE = keccak256(toHex("ADMIN_ROLE"));
const DEFAULT_ADMIN_ROLE = "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex;

// Managed contracts with their whitelisted roles (from Deploy.s.sol)
const MANAGED_CONTRACTS: { name: string; key: keyof typeof CONTRACTS; role?: string }[] = [
  { name: "KYC Registry", key: "kyc", role: "VERIFIER_ROLE" },
  { name: "Protocol Config", key: "config", role: "OPERATOR_ROLE" },
  { name: "Resolver", key: "resolver", role: "MINTER_ROLE" },
  { name: "FoodBarn Vault", key: "foodbarn", role: "DISPATCHER_ROLE" },
  { name: "Hub Redemption", key: "hubRedemption", role: "HUB_ROLE" },
  { name: "Deal Template Registry", key: "dealTemplate", role: "GUARDIAN_ROLE" },
  { name: "Policy Adapter", key: "policy", role: "GRANTER_ROLE" },
  { name: "Rental Vault", key: "rental", role: "CREDITOR_ROLE" },
  { name: "Swap Vault", key: "swap", role: "RESOLVER_ROLE" },
  { name: "Task Vault", key: "task", role: "CREDITOR_ROLE" },
  { name: "Subscription Vault", key: "subscription", role: "CREDITOR_ROLE" },
  { name: "Stake Market Factory", key: "stakeFactory", role: "RESOLVER_ROLE" },
  // Registered but not whitelisted (super-admin only)
  { name: "Escrow Vault", key: "escrow" },
  { name: "Receipt Mirror Adapter", key: "mirror" },
  { name: "Circle", key: "circle" },
  { name: "Bid Circle", key: "bidCircle" },
  { name: "Reputation Stake", key: "reputationStake" },
  { name: "Stake AMM", key: "stakeAmm" },
];

type ManagedInfo = { registered: boolean; roleWhitelisted: boolean };

/// Admin surface: manage roles on managed contracts via AdminRegistry.
/// Shows registry introspection (managed contracts, whitelisted roles, role holders)
/// and admin actions (grant/revoke via registry). The chain is the source of truth —
/// the table only updates after the transaction receipt lands.
export default function AdminSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"grant" | "revoke">("grant");

  // Registry state
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [managedContracts, setManagedContracts] = useState<Map<string, ManagedInfo>>(new Map());

  // Grant/revoke form
  const [selectedContract, setSelectedContract] = useState<string>("");
  const [selectedRole, setSelectedRole] = useState<string>("");
  const [targetAccount, setTargetAccount] = useState<string>("");

  const deployed = isDeployed(CONTRACTS.adminRegistry);
  const parsedTarget = useMemo(() => parseAddress(targetAccount), [targetAccount]);

  const fail = useCallback((msg: string) => {
    setError(msg);
    toast.error(msg);
  }, []);

  const loadRegistryState = useCallback(async () => {
    if (!publicClient || !account) return;
    setLoading(true);
    try {
      const [superAdmin, admin] = await Promise.all([
        publicClient.readContract({
          address: CONTRACTS.adminRegistry,
          abi: adminRegistryAbi,
          functionName: "hasRole",
          args: [SUPER_ADMIN_ROLE, account],
        }),
        publicClient.readContract({
          address: CONTRACTS.adminRegistry,
          abi: adminRegistryAbi,
          functionName: "hasRole",
          args: [ADMIN_ROLE, account],
        }),
      ]);
      setIsSuperAdmin(superAdmin as boolean);
      setIsAdmin(admin as boolean);

      const contracts = new Map<string, ManagedInfo>();
      for (const { key } of MANAGED_CONTRACTS) {
        const addr = CONTRACTS[key];
        if (!isDeployed(addr)) continue;
        try {
          const info = (await publicClient.readContract({
            address: CONTRACTS.adminRegistry,
            abi: adminRegistryAbi,
            functionName: "managed",
            args: [addr],
          })) as unknown as ManagedInfo;
          contracts.set(key, info);
        } catch {
          /* skip contracts the registry cannot introspect */
        }
      }
      setManagedContracts(contracts);
      setError(null);
    } catch (e) {
      const msg = errorText(e, "Failed to load registry state");
      setError(msg);
      toast.error("Could not load registry", { description: msg });
    } finally {
      setLoading(false);
    }
  }, [publicClient, account]);

  useEffect(() => {
    if (!publicClient || !account || !deployed) return;
    void loadRegistryState();
  }, [publicClient, account, deployed, loadRegistryState]);

  const selectedMeta = MANAGED_CONTRACTS.find(({ key }) => key === selectedContract);
  const selectedInfo = selectedContract ? managedContracts.get(selectedContract) : null;

  const roleOptions = useMemo(() => {
    const roles: string[] = [];
    if (selectedMeta?.role) roles.push(selectedMeta.role);
    if (isSuperAdmin) {
      roles.push(
        "DEFAULT_ADMIN_ROLE",
        "MINTER_ROLE",
        "RECEIPT_MIRROR_ROLE",
      );
    }
    return roles;
  }, [selectedMeta, isSuperAdmin]);

  function validate(): string | null {
    if (!isConnected || !account) return "Connect a wallet first.";
    if (!selectedContract || !selectedMeta) return "Select a managed contract.";
    if (!selectedInfo?.registered) return "That contract is not registered in AdminRegistry.";
    if (!selectedRole) return "Select a role.";
    if (!parsedTarget) return "Enter a valid 0x account address.";
    if (parsedTarget === ZERO_ADDRESS) return "Cannot target the zero address.";
    return null;
  }

  async function submitRole() {
    const problem = validate();
    if (problem) {
      fail(problem);
      return;
    }
    if (!ready || !walletClient || !publicClient || !account || !parsedTarget || !selectedMeta) return;

    setBusy(true);
    setError(null);
    try {
      const contractAddr = CONTRACTS[selectedMeta.key];
      const roleHash = keccak256(toHex(selectedRole));
      const functionName =
        mode === "grant"
          ? isSuperAdmin
            ? "grantRoleOnAsSuper"
            : "grantRoleOn"
          : isSuperAdmin
            ? "revokeRoleOnAsSuper"
            : "revokeRoleOn";
      const hash = await walletClient.writeContract({
        address: CONTRACTS.adminRegistry,
        abi: adminRegistryAbi,
        functionName,
        account: account as Address,
        args: [contractAddr, roleHash, parsedTarget],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      await loadRegistryState();
      toast.success(`${selectedRole} ${mode === "grant" ? "granted" : "revoked"} on ${selectedMeta.name}`, {
        description: `${parsedTarget.slice(0, 6)}…${parsedTarget.slice(-4)} · confirmed on-chain`,
      });
      setTargetAccount("");
    } catch (e) {
      const msg = errorText(e, `${mode === "grant" ? "grantRole" : "revokeRole"} failed`);
      setError(msg);
      toast.error(mode === "grant" ? "Grant failed" : "Revoke failed", { description: msg });
    } finally {
      setBusy(false);
    }
  }

  const canManage = isSuperAdmin || isAdmin;
  const managedRows = MANAGED_CONTRACTS.filter(({ key }) => isDeployed(CONTRACTS[key]));

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <CardHeader
          title="Admin registry"
          subtitle="Grant and revoke roles on managed contracts. Every change is an on-chain transaction."
          action={
            <span className="inline-flex items-center gap-1.5 text-xs text-ink-2">
              <ShieldCheck size={15} /> AdminRegistry
            </span>
          }
        />
      </Card>

      {error && (
        <p
          role="alert"
          className="flex items-start gap-1.5 rounded-xl border border-negative/25 bg-negative/5 px-3.5 py-2.5 text-sm text-negative"
        >
          <Warning size={15} className="mt-0.5 shrink-0" /> {error}
        </p>
      )}

      {!deployed && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-sm text-warning">
          AdminRegistry is not deployed — set NEXT_PUBLIC_ADMIN_REGISTRY to enable this surface.
        </p>
      )}

      {deployed && !isConnected && (
        <Card className="p-5">
          <p className="text-sm text-ink-2">Connect a wallet to inspect your roles and manage access.</p>
        </Card>
      )}

      {deployed && isConnected && (
        <>
          <Card className="p-5">
            <CardHeader
              title="Your access"
              action={
                <div className="flex flex-wrap items-center gap-2">
                  {isSuperAdmin && (
                    <StatusPill icon="verified" tone="positive">Super Admin</StatusPill>
                  )}
                  {isAdmin && !isSuperAdmin && (
                    <StatusPill icon="verified" tone="positive">Admin</StatusPill>
                  )}
                  {!isSuperAdmin && !isAdmin && (
                    <StatusPill icon="warning" tone="warning">No admin role</StatusPill>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void loadRegistryState()}
                    disabled={loading || busy}
                  >
                    <ArrowsClockwise size={14} className={loading ? "animate-spin" : undefined} />
                    {loading ? "Refreshing…" : "Refresh"}
                  </Button>
                </div>
              }
            />
            <p className="mt-2 text-sm leading-relaxed text-ink-2">
              {isSuperAdmin
                ? "You have full control: can grant/revoke any role on any managed contract."
                : isAdmin
                  ? "You can grant/revoke whitelisted roles on managed contracts."
                  : "You need SUPER_ADMIN_ROLE or ADMIN_ROLE to manage contracts."}
            </p>
          </Card>

          <Card className="p-5">
            <CardHeader
              title="Managed contracts"
              subtitle="Registered + role-whitelisted state as reported by AdminRegistry"
            />
            <div className="mt-4 overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/60">
                  <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.12em] text-ink-2">
                    <th className="px-3 py-2.5 font-semibold">Contract</th>
                    <th className="px-3 py-2.5 font-semibold">Address</th>
                    <th className="px-3 py-2.5 font-semibold">Registered</th>
                    <th className="px-3 py-2.5 font-semibold">Role whitelisted</th>
                  </tr>
                </thead>
                <tbody>
                  {managedRows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-5 text-center text-xs text-ink-2">
                        No managed contracts are deployed on this network.
                      </td>
                    </tr>
                  )}
                  {managedRows.map(({ name, key }) => {
                    const addr = CONTRACTS[key];
                    const info = managedContracts.get(key);
                    return (
                      <tr key={key} className="border-b border-line/60 last:border-0">
                        <td className="px-3 py-2.5 font-medium text-ink">{name}</td>
                        <td className="px-3 py-2.5 font-mono text-xs text-ink-2">
                          {addr.slice(0, 6)}…{addr.slice(-4)}
                        </td>
                        <td className="px-3 py-2.5">
                          {info?.registered ? (
                            <StatusPill icon="verified" tone="positive">Yes</StatusPill>
                          ) : (
                            <StatusPill icon="pause" tone="neutral">No</StatusPill>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {info?.roleWhitelisted ? (
                            <StatusPill icon="verified" tone="positive">Yes</StatusPill>
                          ) : (
                            <StatusPill icon="pause" tone="neutral">No</StatusPill>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {canManage && (
            <Card className="p-5">
              <CardHeader title="Manage roles" subtitle="Grant or revoke a role on a registered contract" />
              <div className="mt-4 space-y-4">
                <SegmentedControl
                  options={[
                    { id: "grant", label: "Grant" },
                    { id: "revoke", label: "Revoke" },
                  ]}
                  value={mode}
                  onChange={(t) => {
                    setMode(t as "grant" | "revoke");
                    setError(null);
                  }}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Contract">
                    <Select
                      value={selectedContract}
                      onChange={(e) => {
                        setSelectedContract(e.target.value);
                        setSelectedRole("");
                        setError(null);
                      }}
                      aria-label="Contract"
                    >
                      <option value="">Select a contract…</option>
                      {managedRows
                        .filter(({ key }) => managedContracts.get(key)?.registered)
                        .map(({ name, key }) => (
                          <option key={key} value={key}>
                            {name}
                          </option>
                        ))}
                    </Select>
                  </Field>

                  <Field label="Role">
                    <Select
                      value={selectedRole}
                      onChange={(e) => {
                        setSelectedRole(e.target.value);
                        setError(null);
                      }}
                      disabled={!selectedContract}
                      aria-label="Role"
                    >
                      <option value="">Select a role…</option>
                      {roleOptions.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </Select>
                  </Field>

                  <Field
                    label="Account address"
                    hint="0x…"
                    className="sm:col-span-2"
                    error={
                      targetAccount.trim() && !parsedTarget ? "Enter a valid 0x account address." : null
                    }
                  >
                    <Input
                      value={targetAccount}
                      onChange={(e) => {
                        setTargetAccount(e.target.value.trim());
                        setError(null);
                      }}
                      placeholder="0x…"
                      spellCheck={false}
                      autoComplete="off"
                      aria-label="Account address"
                    />
                  </Field>
                </div>

                {!selectedMeta?.role && selectedContract && selectedInfo?.registered && !isSuperAdmin && (
                  <p className="text-xs text-warning">
                    This contract has no whitelisted role for admins — only a super admin can assign roles here.
                  </p>
                )}

                <Button
                  onClick={() => void submitRole()}
                  disabled={busy || !selectedContract || !selectedRole || !parsedTarget}
                  variant={mode === "grant" ? "brand" : "danger"}
                >
                  {busy ? "Signing…" : mode === "grant" ? "Grant role" : "Revoke role"}
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
