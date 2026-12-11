// Chain adapter for the admin service (services/admin/http.mjs).
//
// Wraps the on-chain AdminRegistry (src/AdminRegistry.sol) with viem: read-only
// introspection (managed contracts, whitelisted roles, role holders) and *prepared
// transactions* for writes. The server never holds keys — every write returns
// { to, data, value } calldata the caller signs with their own wallet.
//
// Env:
//   ADMIN_RPC_URL   (default http://localhost:8545)
//   ADMIN_CHAIN_ID  (default 31337)
//   ADMIN_REGISTRY  (deployed AdminRegistry address — required)
//
// The adapter is injected into createAdminServer({ chain }); tests inject a fake.

import {
  createPublicClient,
  defineChain,
  http,
  encodeFunctionData,
  keccak256,
  encodeAbiParameters,
  parseAbiParameters,
} from 'viem';
import { baseSepolia } from 'viem/chains';

const RPC_URL = process.env.ADMIN_RPC_URL || 'http://localhost:8545';
const CHAIN_ID = Number(process.env.ADMIN_CHAIN_ID || 31337);
const REGISTRY = process.env.ADMIN_REGISTRY || '';

// Minimal ABI fragments for the AdminRegistry surface the service needs.
const REGISTRY_ABI = [
  { type: 'function', name: 'managed', stateMutability: 'view', inputs: [{ name: '', type: 'address' }], outputs: [{ name: 'registered', type: 'bool' }, { name: 'roleWhitelisted', type: 'bool' }] },
  { type: 'function', name: 'whitelisted', stateMutability: 'view', inputs: [{ name: '', type: 'bytes32' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'hasRole', stateMutability: 'view', inputs: [{ name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'canManage', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }, { name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }], outputs: [{ type: 'bool' }] },
  { type: 'function', name: 'grantRoleOn', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [] },
  { type: 'function', name: 'revokeRoleOn', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [] },
  { type: 'function', name: 'grantRoleOnAsSuper', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [] },
  { type: 'function', name: 'revokeRoleOnAsSuper', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [] },
  { type: 'function', name: 'register', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'roleWhitelisted', type: 'bool' }], outputs: [] },
  { type: 'function', name: 'unregister', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }], outputs: [] },
  { type: 'function', name: 'whitelistRole', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'unwhitelistRole', stateMutability: 'nonpayable', inputs: [{ name: 'contract_', type: 'address' }, { name: 'role', type: 'bytes32' }], outputs: [] },
  { type: 'function', name: 'grantRole', stateMutability: 'nonpayable', inputs: [{ name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [] },
  { type: 'function', name: 'revokeRole', stateMutability: 'nonpayable', inputs: [{ name: 'role', type: 'bytes32' }, { name: 'account', type: 'address' }], outputs: [] },
  { type: 'function', name: 'getRoleMemberCount', stateMutability: 'view', inputs: [{ name: 'role', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'getRoleMember', stateMutability: 'view', inputs: [{ name: 'role', type: 'bytes32' }, { name: 'index', type: 'uint256' }], outputs: [{ type: 'address' }] },
  { type: 'function', name: 'SUPER_ADMIN_ROLE', stateMutability: 'view', inputs: [], outputs: [{ type: 'bytes32' }] },
  { type: 'function', name: 'ADMIN_ROLE', stateMutability: 'view', inputs: [], outputs: [{ type: 'bytes32' }] },
];

// AccessControl read surface on managed contracts (for roleHolders).
const ACCESSCONTROL_ABI = [
  { type: 'function', name: 'getRoleMemberCount', stateMutability: 'view', inputs: [{ name: 'role', type: 'bytes32' }], outputs: [{ type: 'uint256' }] },
  { type: 'function', name: 'getRoleMember', stateMutability: 'view', inputs: [{ name: 'role', type: 'bytes32' }, { name: 'index', type: 'uint256' }], outputs: [{ type: 'address' }] },
];

function chainFor(id, rpcUrl) {
  if (id === 84532) return baseSepolia;
  return defineChain({
    id,
    name: `OpenShop Chain ${id}`,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
}

/// Build a viem public client + registry address pair.
export function makeRegistryClient({ rpcUrl, chainId, registry } = {}) {
  const url = rpcUrl || RPC_URL;
  const id = Number(chainId || CHAIN_ID);
  const addr = registry || REGISTRY;
  if (!addr) throw new Error('ADMIN_REGISTRY address required');
  return {
    client: createPublicClient({ chain: chainFor(id, url), transport: http(url) }),
    registry: addr,
  };
}

/// Build the chain adapter. `deps` allows tests to inject a fake client.
/// `knownContracts` is a list of { contract, roles } entries used to enumerate
/// managed contracts and probe whitelisted (contract, role) pairs.
export function makeChainAdapter({ client, registry, knownContracts = [] } = {}) {
  if (!client || !registry) throw new Error('makeChainAdapter requires { client, registry }');

  const reg = { address: registry, abi: REGISTRY_ABI };
  const ac = (addr) => ({ address: addr, abi: ACCESSCONTROL_ABI });

  function requireRegistry() {
    if (!registry) throw new Error('ADMIN_REGISTRY not configured');
  }

  function preparedTx(functionName, args) {
    const data = encodeFunctionData({ abi: REGISTRY_ABI, functionName, args });
    return { to: registry, data, value: '0' };
  }

  return {
    // -- introspection -------------------------------------------------------

    async listManaged() {
      const out = [];
      for (const { contract } of knownContracts) {
        const info = await client.readContract({ ...reg, functionName: 'managed', args: [contract] });
        out.push({ contract, registered: info[0], roleWhitelisted: info[1] });
      }
      return out;
    },

    async listWhitelisted() {
      // The registry stores whitelisted[keccak256(contract, role)] — we can't enumerate
      // the mapping, so we probe known (contract, role) pairs from knownContracts.
      const out = [];
      for (const { contract, roles = [] } of knownContracts) {
        for (const role of roles) {
          const key = keccak256(encodeAbiParameters(parseAbiParameters('address, bytes32'), [contract, role]));
          const ok = await client.readContract({ ...reg, functionName: 'whitelisted', args: [key] });
          if (ok) out.push({ contract, role });
        }
      }
      return out;
    },

    async roleHolders(contract, role) {
      const count = await client.readContract({ ...ac(contract), functionName: 'getRoleMemberCount', args: [role] });
      const holders = [];
      for (let i = 0n; i < count; i++) {
        holders.push(await client.readContract({ ...ac(contract), functionName: 'getRoleMember', args: [role, i] }));
      }
      return holders;
    },

    async hasRole(role, account) {
      return client.readContract({ ...reg, functionName: 'hasRole', args: [role, account] });
    },

    async canManage(account, contract, role) {
      return client.readContract({ ...reg, functionName: 'canManage', args: [account, contract, role] });
    },

    // -- prepared transactions (caller signs with their own wallet) ---------

    async grantRoleOn({ contract, role, account }) {
      requireRegistry();
      return preparedTx('grantRoleOn', [contract, role, account]);
    },
    async revokeRoleOn({ contract, role, account }) {
      requireRegistry();
      return preparedTx('revokeRoleOn', [contract, role, account]);
    },
    async grantRoleOnAsSuper({ contract, role, account }) {
      requireRegistry();
      return preparedTx('grantRoleOnAsSuper', [contract, role, account]);
    },
    async revokeRoleOnAsSuper({ contract, role, account }) {
      requireRegistry();
      return preparedTx('revokeRoleOnAsSuper', [contract, role, account]);
    },
    async register({ contract, roleWhitelisted }) {
      requireRegistry();
      return preparedTx('register', [contract, roleWhitelisted]);
    },
    async unregister({ contract }) {
      requireRegistry();
      return preparedTx('unregister', [contract]);
    },
    async whitelistRole({ contract, role }) {
      requireRegistry();
      return preparedTx('whitelistRole', [contract, role]);
    },
    async unwhitelistRole({ contract, role }) {
      requireRegistry();
      return preparedTx('unwhitelistRole', [contract, role]);
    },
    async grantAdminRole({ account }) {
      requireRegistry();
      const adminRole = await client.readContract({ ...reg, functionName: 'ADMIN_ROLE', args: [] });
      return preparedTx('grantRole', [adminRole, account]);
    },
    async revokeAdminRole({ account }) {
      requireRegistry();
      const adminRole = await client.readContract({ ...reg, functionName: 'ADMIN_ROLE', args: [] });
      return preparedTx('revokeRole', [adminRole, account]);
    },
  };
}

export default { makeRegistryClient, makeChainAdapter };
