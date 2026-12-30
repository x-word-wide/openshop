// Read-only on-chain agreement state for the agreement tools.
//
// The agent must never invent a balance or claim a payment succeeded. After a wallet signs
// `createAgreement`, the agent calls `openshop_get_agreement` to read the contract's own
// state. No keys, no writes, no custody.
//
// Funding is separate: `EscrowVault.credit` is called by the receipt mirror when a PSP
// payment lands. `createAgreement` alone leaves the status at NONE (awaiting funding).

import { createPublicClient, defineChain, http } from 'viem';
import { baseSepolia } from 'viem/chains';
import { ToolError } from './tools.mjs';

export const STATUS_CODES = ['NONE', 'FUNDED', 'DISPUTED', 'SETTLED', 'REFUNDED'];
export const STATUS_LABELS = [
  'Awaiting funding',
  'Escrow held',
  'Disputed',
  'Settled',
  'Refunded',
];

const ESCROW_READ_ABI = [
  { type: 'function', name: 'statusOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: [{ type: 'uint8' }] },
  { type: 'function', name: 'fundedAmountOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'feeOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'releasedAmountOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'totalMilestoneOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'autoReleaseAtOf', stateMutability: 'view', inputs: [{ name: 'id', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
];

export function statusLabel(code) {
  return STATUS_LABELS[Number(code)] ?? 'Unknown';
}

export function statusCodeName(code) {
  return STATUS_CODES[Number(code)] ?? 'UNKNOWN';
}

function chainFor(id, rpcUrl) {
  if (id === 84532) return baseSepolia;
  return defineChain({
    id,
    name: `OpenShop Chain ${id}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

export function escrowAddress() {
  return process.env.ESCROW_ADDRESS || '0xFb128C555925B39D12C6119283103A4777bb3B00';
}

export function makeEscrowClient({ rpcUrl, chainId } = {}) {
  const url = rpcUrl || process.env.RPC_URL || 'https://sepolia.base.org';
  const id = Number(chainId || process.env.CHAIN_ID || 84532);
  return createPublicClient({ chain: chainFor(id, url), transport: http(url) });
}

/// Read an agreement. Returns integer kobo decimal strings so JSON stays exact.
export async function readAgreement(agreementId, { rpcUrl, chainId, escrow, client } = {}) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(agreementId ?? ''))) {
    throw new ToolError('invalid_agreement_id', 'agreementId must be a 0x-prefixed 32-byte hash', {
      agreementId,
    });
  }
  const address = escrow || escrowAddress();
  const publicClient = client || makeEscrowClient({ rpcUrl, chainId });
  const base = { address, abi: ESCROW_READ_ABI };

  let statusCode;
  let fundedAmount;
  let fee;
  let releasedAmount;
  let totalMilestone;
  let autoReleaseAt;
  try {
    [statusCode, fundedAmount, fee, releasedAmount, totalMilestone, autoReleaseAt] = await Promise.all([
      publicClient.readContract({ ...base, functionName: 'statusOf', args: [agreementId] }),
      publicClient.readContract({ ...base, functionName: 'fundedAmountOf', args: [agreementId] }),
      publicClient.readContract({ ...base, functionName: 'feeOf', args: [agreementId] }),
      publicClient.readContract({ ...base, functionName: 'releasedAmountOf', args: [agreementId] }),
      publicClient.readContract({ ...base, functionName: 'totalMilestoneOf', args: [agreementId] }),
      publicClient.readContract({ ...base, functionName: 'autoReleaseAtOf', args: [agreementId] }),
    ]);
  } catch (e) {
    throw new ToolError('rpc_error', 'could not read the agreement from chain', {
      agreementId,
      detail: e?.shortMessage || e?.message || String(e),
    });
  }

  const status = Number(statusCode);
  const autoReleaseEpoch = Number(autoReleaseAt);
  return {
    agreementId,
    escrow: address,
    status: statusCodeName(status),
    statusCode: status,
    statusLabel: statusLabel(status),
    fundedAmountKobo: String(fundedAmount),
    feeKobo: String(fee),
    releasedAmountKobo: String(releasedAmount),
    totalMilestoneKobo: String(totalMilestone),
    autoReleaseAt: autoReleaseEpoch > 0 ? new Date(autoReleaseEpoch * 1000).toISOString() : null,
    autoReleaseAtEpoch: autoReleaseEpoch,
    note:
      status === 0
        ? 'Agreement exists but is not funded yet. Funding arrives through the receipt mirror when a payment lands; do not call it paid.'
        : 'Read directly from the escrow contract.',
  };
}

export default { readAgreement, statusLabel, statusCodeName, makeEscrowClient, escrowAddress };
