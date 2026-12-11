"use client";

import { useState, useEffect } from "react";
import { keccak256, toHex, type Address, type Hex } from "viem";
import { ShieldCheck } from "@phosphor-icons/react";
import {
  adminRegistryAbi,
  CONTRACTS,
  ZERO_ADDRESS,
  isDeployed,
} from "@/lib/contracts";
import { useChain } from "@/lib/useChain";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Input";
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
/// and admin actions (grant/revoke via registry).
export default function AdminSurface() {
  const { account, isConnected, walletClient, publicClient, ready } = useChain();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<"overview" | "grant" | "revoke">("overview");

  // Registry state
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [managedContracts, setManagedContracts] = useState<Map<string, ManagedInfo>>(new Map());

  // Grant/revoke form
  const [selectedContract, setSelectedContract] = useState<string>("");
  const [selectedRole, setSelectedRole] = useState<string>("");
  const [targetAccount, setTargetAccount] = useState<Address>(ZERO_ADDRESS);

  const deployed = isDeployed(CONTRACTS.adminRegistry);

  function fail(msg: string) { setError(msg); }
  function need() { if (!ready) { fail("Connect a wallet first."); return false; } return true; }

  // Load registry state
  useEffect(() => {
    if (!publicClient || !account || !deployed) return;
    loadRegistryState();
  }, [publicClient, account, deployed]);

  async function loadRegistryState() {
    if (!publicClient || !account) return;
    try {
      // Check if user is super admin or admin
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

      // Load managed contracts
      const contracts = new Map<string, ManagedInfo>();
      for (const { key } of MANAGED_CONTRACTS) {
        const addr = CONTRACTS[key];
        if (!isDeployed(addr)) continue;
        const info = await publicClient.readContract({
          address: CONTRACTS.adminRegistry,
          abi: adminRegistryAbi,
          functionName: "managed",
          args: [addr],
        }) as unknown as ManagedInfo;
        contracts.set(key, info);
      }
      setManagedContracts(contracts);
    } catch (e: any) {
      fail(e?.message ?? "Failed to load registry state");
    }
  }

  async function grantRole() {
    if (!need() || !selectedContract || !selectedRole) return;
    setBusy(true); setError(null);
    try {
      const contractAddr = CONTRACTS[selectedContract as keyof typeof CONTRACTS];
      const roleHash = keccak256(toHex(selectedRole));
      
      // Use grantRoleOn if admin, grantRoleOnAsSuper if super admin
      const functionName = isSuperAdmin ? "grantRoleOnAsSuper" : "grantRoleOn";
      await walletClient!.writeContract({
        address: CONTRACTS.adminRegistry,
        abi: adminRegistryAbi,
        functionName,
        account: account!,
        args: [contractAddr, roleHash, targetAccount],
      });
      await loadRegistryState();
    } catch (e: any) { fail(e?.message ?? "grantRole failed"); } finally { setBusy(false); }
  }

  async function revokeRole() {
    if (!need() || !selectedContract || !selectedRole) return;
    setBusy(true); setError(null);
    try {
      const contractAddr = CONTRACTS[selectedContract as keyof typeof CONTRACTS];
      const roleHash = keccak256(toHex(selectedRole));
      
      // Use revokeRoleOn if admin, revokeRoleOnAsSuper if super admin
      const functionName = isSuperAdmin ? "revokeRoleOnAsSuper" : "revokeRoleOn";
      await walletClient!.writeContract({
        address: CONTRACTS.adminRegistry,
        abi: adminRegistryAbi,
        functionName,
        account: account!,
        args: [contractAddr, roleHash, targetAccount],
      });
      await loadRegistryState();
    } catch (e: any) { fail(e?.message ?? "revokeRole failed"); } finally { setBusy(false); }
  }

  const canManage = isSuperAdmin || isAdmin;
  const selectedContractInfo = selectedContract ? managedContracts.get(selectedContract) : null;
  const selectedContractDeployed = selectedContract ? isDeployed(CONTRACTS[selectedContract as keyof typeof CONTRACTS]) : false;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm text-ink-2">
        <ShieldCheck size={16} />
        Admin management. Grant/revoke roles on managed contracts via AdminRegistry.
      </div>

      {error && <p className="rounded-lg border border-negative/30 bg-negative/5 px-3 py-2 text-sm text-negative">{error}</p>}

      {!deployed && (
        <p className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
          AdminRegistry is not deployed — set NEXT_PUBLIC_ADMIN_REGISTRY to enable this surface.
        </p>
      )}

      {deployed && !isConnected && (
        <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
          Connect a wallet to manage roles.
        </p>
      )}

      {deployed && isConnected && (
        <>
          <Card className="p-5">
            <CardHeader 
              title="Your access" 
              action={
                <div className="flex gap-2">
                  {isSuperAdmin && <StatusPill icon="verified" tone="positive">Super Admin</StatusPill>}
                  {isAdmin && !isSuperAdmin && <StatusPill icon="verified" tone="positive">Admin</StatusPill>}
                  {!isSuperAdmin && !isAdmin && <StatusPill icon="warning" tone="warning">No admin role</StatusPill>}
                </div>
              }
            />
            <p className="mt-2 text-sm text-ink-2">
              {isSuperAdmin 
                ? "You have full control: can grant/revoke any role on any managed contract."
                : isAdmin
                ? "You can grant/revoke whitelisted roles on managed contracts."
                : "You need SUPER_ADMIN_ROLE or ADMIN_ROLE to manage contracts."}
            </p>
          </Card>

          <Card className="p-5">
            <CardHeader title="Managed contracts" />
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-ink-2">
                    <th className="pb-2 pr-4 font-medium">Contract</th>
                    <th className="pb-2 pr-4 font-medium">Address</th>
                    <th className="pb-2 pr-4 font-medium">Registered</th>
                    <th className="pb-2 font-medium">Whitelisted</th>
                  </tr>
                </thead>
                <tbody>
                  {MANAGED_CONTRACTS.map(({ name, key }) => {
                    const addr = CONTRACTS[key];
                    const info = managedContracts.get(key);
                    const isDeployedContract = isDeployed(addr);
                    return (
                      <tr key={key} className="border-b border-line/50 last:border-0">
                        <td className="py-2 pr-4">{name}</td>
                        <td className="py-2 pr-4 font-mono text-xs">{isDeployedContract ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "—"}</td>
                        <td className="py-2 pr-4">
                          {info?.registered ? <StatusPill icon="verified" tone="positive">Yes</StatusPill> : <StatusPill icon="pause" tone="neutral">No</StatusPill>}
                        </td>
                        <td className="py-2">
                          {info?.roleWhitelisted ? <StatusPill icon="verified" tone="positive">Yes</StatusPill> : <StatusPill icon="pause" tone="neutral">No</StatusPill>}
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
              <CardHeader title="Manage roles" />
              <div className="mt-4 space-y-4">
                <SegmentedControl
                  options={[
                    { id: "grant", label: "Grant" },
                    { id: "revoke", label: "Revoke" },
                  ]}
                  value={activeTab === "overview" ? "grant" : activeTab}
                  onChange={(t) => setActiveTab(t as "grant" | "revoke")}
                />

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Contract">
                    <select
                      value={selectedContract}
                      onChange={(e) => setSelectedContract(e.target.value)}
                      className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                    >
                      <option value="">Select a contract…</option>
                      {MANAGED_CONTRACTS.filter(({ key }) => {
                        const info = managedContracts.get(key);
                        return info?.registered;
                      }).map(({ name, key }) => (
                        <option key={key} value={key}>{name}</option>
                      ))}
                    </select>
                  </Field>

                  <Field label="Role">
                    <select
                      value={selectedRole}
                      onChange={(e) => setSelectedRole(e.target.value)}
                      className="h-9 w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
                      disabled={!selectedContract}
                    >
                      <option value="">Select a role…</option>
                      {MANAGED_CONTRACTS.find(({ key }) => key === selectedContract)?.role && (
                        <option value={MANAGED_CONTRACTS.find(({ key }) => key === selectedContract)!.role!}>
                          {MANAGED_CONTRACTS.find(({ key }) => key === selectedContract)!.role}
                        </option>
                      )}
                      {isSuperAdmin && (
                        <>
                          <option value="DEFAULT_ADMIN_ROLE">DEFAULT_ADMIN_ROLE</option>
                          <option value="MINTER_ROLE">MINTER_ROLE</option>
                          <option value="RECEIPT_MIRROR_ROLE">RECEIPT_MIRROR_ROLE</option>
                        </>
                      )}
                    </select>
                  </Field>

                  <Field label="Account address" className="sm:col-span-2">
                    <Input
                      value={targetAccount}
                      onChange={(e) => setTargetAccount(e.target.value as Address)}
                      placeholder="0x…"
                    />
                  </Field>
                </div>

                <Button
                  onClick={activeTab === "grant" ? grantRole : revokeRole}
                  disabled={busy || !selectedContract || !selectedRole || targetAccount === ZERO_ADDRESS}
                  variant={activeTab === "grant" ? "primary" : "danger"}
                >
                  {busy ? "Signing…" : activeTab === "grant" ? "Grant role" : "Revoke role"}
                </Button>
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  );
}