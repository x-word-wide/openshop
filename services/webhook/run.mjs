// Anchor webhook runner — wires the webhook receiver to the KYC bridge.
//
// Flow:
//   1. Anchor fires webhook: customer.identification.approved (customerId in payload)
//   2. Look up smart account from mapping store (registered during wallet provisioning)
//   3. Call bridge.processKycVerdict(customerId, account) — re-fetches from Anchor,
//      derives nullifier, writes to on-chain KYCRegistry
//
// Env:
//   WEBHOOK_PORT (default 3006), WEBHOOK_HOST (default 127.0.0.1)
//   ANCHOR_API_KEY, ANCHOR_WEBHOOK_SECRET (for Anchor client + webhook verification)
//   KYC_RPC_URL, KYC_REGISTRY, KYC_VERIFIER_PRIVATE_KEY (for chain writes)
//
// Run: node services/webhook/run.mjs

import { startServer } from './receive.mjs';
import { processKycVerdict } from '../kyc/anchor-bridge.mjs';
import { createKycMappingStore } from '../kyc/kyc-mapping.mjs';
import { anchor } from '../anchor/anchor-client.mjs';
import { createPublicClient, http, createWalletClient } from 'viem';
import { base } from 'viem/chains';
import { privateKeyToAccount } from 'viem/accounts';
import kycAbi from '../../web/abi/KYCRegistry.json' with { type: 'json' };

const PORT = Number(process.env.WEBHOOK_PORT || 3006);
const HOST = process.env.WEBHOOK_HOST || '127.0.0.1';
const RPC_URL = process.env.KYC_RPC_URL || 'http://localhost:8545';
const REGISTRY = process.env.KYC_REGISTRY;
const PRIVATE_KEY = process.env.KYC_VERIFIER_PRIVATE_KEY;

if (!REGISTRY || !PRIVATE_KEY) {
  console.error('KYC_REGISTRY and KYC_VERIFIER_PRIVATE_KEY required');
  process.exit(1);
}

// Chain adapter (same interface as services/kyc/http.mjs)
const publicClient = createPublicClient({ chain: base, transport: http(RPC_URL) });
const account = privateKeyToAccount(PRIVATE_KEY);
const walletClient = createWalletClient({ account, chain: base, transport: http(RPC_URL) });

const chain = {
  async setKyc(nullifier, tier, countryCode) {
    const { request } = await publicClient.simulateContract({
      address: REGISTRY,
      abi: kycAbi,
      functionName: 'setKyc',
      args: [nullifier, tier, countryCode],
      account,
    });
    const hash = await walletClient.writeContract(request);
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  },
  async linkAccount(accountAddr, nullifier) {
    const { request } = await publicClient.simulateContract({
      address: REGISTRY,
      abi: kycAbi,
      functionName: 'linkAccount',
      args: [accountAddr, nullifier],
      account,
    });
    const hash = await walletClient.writeContract(request);
    await publicClient.waitForTransactionReceipt({ hash });
    return hash;
  },
};

// Mapping store (in-memory; swap for Redis in production)
const mappingStore = createKycMappingStore();

// Webhook handlers
const handlers = {
  async onKycStatus({ status, payload }) {
    const customerId = payload?.data?.attributes?.customerId;
    if (!customerId) {
      console.error('webhook: missing customerId in payload');
      return;
    }

    if (status !== 'approved') {
      console.log(`webhook: KYC ${status} for ${customerId} — skipping`);
      return;
    }

    // Look up the smart account
    const accountAddr = mappingStore.lookup(customerId);
    if (!accountAddr) {
      console.log(`webhook: no mapping for ${customerId} — skipping linkAccount`);
      // Still write the KYC record (nullifier + tier + country) without linking
      try {
        const result = await processKycVerdict({ customerId, anchorClient: anchor, chain });
        console.log(`webhook: KYC written for ${customerId} (no account linked)`);
      } catch (err) {
        console.error(`webhook: KYC write failed for ${customerId}:`, err.message);
      }
      return;
    }

    // Process the verdict (re-fetch from Anchor, derive nullifier, write to chain)
    try {
      const result = await processKycVerdict({ customerId, account: accountAddr, anchorClient: anchor, chain });
      console.log(`webhook: KYC written + linked for ${customerId} → ${accountAddr}`);
      // Remove the mapping after successful write
      mappingStore.remove(customerId);
    } catch (err) {
      console.error(`webhook: KYC processing failed for ${customerId}:`, err.message);
    }
  },
};

const server = startServer(PORT, handlers);
console.log(`openshop-webhook on http://${HOST}:${PORT}`);
console.log(`  POST /webhook/anchor`);

// Graceful shutdown
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close(() => process.exit(0));
  });
}