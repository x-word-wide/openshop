// @handle → on-chain account resolution for the agreement tools (read-only).
//
// Calls Resolver.resolve(string) on Base Sepolia (or RPC_URL/RESOLVER_ADDRESS overrides).
// This is a convenience for the user's AI so it can turn "@kemi_designs" into the address
// that will sign the agreement. It never writes and never signs.

import { readFileSync } from 'node:fs';
import { createPublicClient, http, getAddress, zeroAddress } from 'viem';
import { baseSepolia } from 'viem/chains';
import { ToolError } from './tools.mjs';

const abi = JSON.parse(readFileSync(new URL('../../web/abi/Resolver.json', import.meta.url), 'utf8'));

const RESOLVER_ADDRESS = process.env.RESOLVER_ADDRESS || '0xc341c46B707008c63cF5990eef5Cd0704923a253';
const RPC_URL = process.env.RPC_URL || process.env.NEXT_PUBLIC_RPC_URL || 'https://sepolia.base.org';

let client;
function getClient() {
  if (!client) {
    client = createPublicClient({ chain: baseSepolia, transport: http(RPC_URL) });
  }
  return client;
}

function normalize(handle) {
  const name = String(handle ?? '').trim().replace(/^@+/, '').toLowerCase();
  if (!/^[a-z0-9_]{1,32}$/.test(name)) {
    throw new ToolError('invalid_handle', 'handle must be 1-32 chars of a-z, 0-9, _', { field: 'handle' });
  }
  return name;
}

/// Returns { handle, account, kycNullifier, found }.
export async function resolveHandle(handle) {
  const name = normalize(handle);
  const [account, kycNullifier] = await getClient().readContract({
    address: RESOLVER_ADDRESS,
    abi,
    functionName: 'resolve',
    args: [name],
  });
  if (!account || account === zeroAddress) {
    return { handle: name, account: null, kycNullifier: null, found: false };
  }
  return { handle: name, account: getAddress(account), kycNullifier, found: true };
}

export default { resolveHandle };
