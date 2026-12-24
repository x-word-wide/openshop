// Escrow contract reads/writes — the money layer.
//
// Reads go through publicClient (no wallet needed). Writes require a
// connected wallet client. Money is never optimistic: every mutation
// re-reads on-chain state afterwards.

import { decodeEventLog, type Address, type Hex } from "viem";
import { CONTRACTS, EMPTY_BYTES32, escrowAbi, resolverAbi } from "../contracts";
import { publicClient, type walletClientFor } from "./chain";

export type WalletClient = ReturnType<typeof walletClientFor>;

export const STATUS_NAMES = [
  "NONE",
  "FUNDED",
  "DISPUTED",
  "SETTLED",
  "REFUNDED",
  "CANCELLED",
] as const;

export type EscrowStatus = (typeof STATUS_NAMES)[number];

export interface AgreementState {
  fundedAmount: bigint;
  fee: bigint;
  releasedAmount: bigint;
  status: EscrowStatus;
  /** Who the money moves between. Null only if the struct read failed. */
  buyer: Address | null;
  seller: Address | null;
  /** The seller's on-chain @handle, when they set one before funding. */
  sellerHandle: string | null;
  feeBps: bigint;
  totalMilestone: bigint;
  autoReleaseAt: bigint;
}

/// Decode a bytes32 handle. The contract stores an opaque key, but in practice
/// it is a short ASCII @handle right-padded with zero bytes; anything else is
/// reported as absent rather than rendered as mojibake.
function decodeHandle(raw: Hex | undefined): string | null {
  if (!raw) return null;
  const hex = raw.slice(2, 66);
  let text = "";
  for (let i = 0; i < hex.length; i += 2) {
    const code = parseInt(hex.slice(i, i + 2), 16);
    if (!code) break;
    if (code < 0x20 || code > 0x7e) return null;
    text += String.fromCharCode(code);
  }
  return text.length > 0 ? text : null;
}

/// Read the full on-chain state of an agreement, including both parties.
/// Never throws — returns null when the read fails.
export async function loadAgreement(id: Hex): Promise<AgreementState | null> {
  try {
    const [raw, handle] = await Promise.all([
      publicClient.readContract({
        address: CONTRACTS.escrow,
        abi: escrowAbi,
        functionName: "getAgreement",
        args: [id],
      }),
      publicClient
        .readContract({
          address: CONTRACTS.escrow,
          abi: escrowAbi,
          functionName: "sellerHandle",
          args: [id],
        })
        .catch(() => undefined),
    ]);

    const a = raw as unknown as {
      buyer: Address;
      seller: Address;
      feeBps: bigint;
      fundedAmount: bigint;
      totalMilestone: bigint;
      fee: bigint;
      releasedAmount: bigint;
      autoReleaseAt: bigint;
      status: number;
    };

    return {
      fundedAmount: a.fundedAmount,
      fee: a.fee,
      releasedAmount: a.releasedAmount,
      status: STATUS_NAMES[a.status] ?? "NONE",
      buyer: a.buyer,
      seller: a.seller,
      sellerHandle: decodeHandle(handle as Hex | undefined),
      feeBps: a.feeBps,
      totalMilestone: a.totalMilestone,
      autoReleaseAt: a.autoReleaseAt,
    };
  } catch {
    return null;
  }
}

/// Resolve `@kemi` (or a bare handle) to an address through the Resolver.
/// Returns null for an unknown name, so callers can say "no such person"
/// instead of sending money to the zero address.
export async function resolveHandle(input: string): Promise<Address | null> {
  const name = input.trim().replace(/^@/, "");
  if (!name) return null;
  try {
    const address = (await publicClient.readContract({
      address: CONTRACTS.resolver,
      abi: resolverAbi,
      functionName: "accountOf",
      args: [name],
    })) as Address;
    return address === "0x0000000000000000000000000000000000000000" ? null : address;
  } catch {
    return null;
  }
}

/// Approve milestone 0 with empty proof. Irreversible — the UI must
/// gate this behind a slide-to-confirm.
export async function approveMilestone(
  client: WalletClient,
  account: Address,
  id: Hex,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.escrow,
    abi: escrowAbi,
    functionName: "approveMilestone",
    account,
    args: [id, 0n, "0x"],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export async function raiseDispute(
  client: WalletClient,
  account: Address,
  id: Hex,
): Promise<Hex> {
  const hash = await client.writeContract({
    address: CONTRACTS.escrow,
    abi: escrowAbi,
    functionName: "raiseDispute",
    account,
    args: [id],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

export interface CreateAgreementParams {
  seller: Address;
  amountKobo: bigint;
  feeBps: bigint;
  windowDays: number;
}

/// Create a single-milestone agreement. Returns the agreement id
/// decoded from the Created event, or null if the event wasn't found.
export async function createAgreement(
  client: WalletClient,
  account: Address,
  params: CreateAgreementParams,
): Promise<Hex | null> {
  const milestone = {
    amount: params.amountKobo,
    dueDateHash: EMPTY_BYTES32,
    proofHash: EMPTY_BYTES32,
    released: false,
  };
  const hash = await client.writeContract({
    address: CONTRACTS.escrow,
    abi: escrowAbi,
    functionName: "createAgreement",
    account,
    args: [
      account,
      params.seller,
      [milestone],
      params.feeBps,
      BigInt(params.windowDays * 86400),
      EMPTY_BYTES32,
    ],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  for (const log of receipt.logs) {
    try {
      const d = decodeEventLog({
        abi: escrowAbi,
        data: log.data,
        topics: log.topics,
      });
      if (d.eventName === "Created") {
        return (d.args as any).agreementId as Hex;
      }
    } catch {}
  }
  return null;
}
