// Manual Base Sepolia fiat flow — the "sandbox way" that bypasses the IP-whitelisted
// Anchor API. You fund a NUBAN via the Anchor DASHBOARD (Accounts → Simulate Transfer),
// then this script does the on-chain half: createAgreement → 2-of-2 attestAndCredit →
// FUNDED. No Anchor API calls.
//
// Usage: node services/attestor/sepolia-manual.mjs
import { createWalletClient, createPublicClient, http, defineChain, decodeEventLog } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SEPOLIA } from '../config.mjs';
import { attestAndCredit } from './attestor.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const escrowAbi = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'EscrowVault.json'), 'utf8'),
);

const chain = defineChain({
  id: SEPOLIA.chainId,
  name: SEPOLIA.name,
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [SEPOLIA.rpcUrl] } },
});

const buyer = privateKeyToAccount(SEPOLIA.buyerPk);
const wallet = createWalletClient({ account: buyer, chain, transport: http(SEPOLIA.rpcUrl) });
const publicClient = createPublicClient({ chain, transport: http(SEPOLIA.rpcUrl) });

const SELLER = '0x000000000000000000000000000000000000dEaD';
const ZERO = '0x' + '0'.repeat(64);
const MILESTONE = 9900n; // ₦99
const FEE_BPS = 100n; // 1% → fee 100 kobo → fundedAmount = 10000 kobo (₦100)
const FUNDED = 10000n;

const receiptNonce = `0x${randomBytes(32).toString('hex')}`;
const expiry = Math.floor(Date.now() / 1000) + 3600;

console.log('[1/3] creating agreement on Base Sepolia…');
const tx = await wallet.writeContract({
  address: SEPOLIA.escrow,
  abi: escrowAbi,
  functionName: 'createAgreement',
  args: [
    buyer.address,
    SELLER,
    [{ amount: MILESTONE, dueDateHash: ZERO, proofHash: ZERO, released: false }],
    FEE_BPS,
    604800n,
    ZERO,
  ],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
let agreementId;
for (const log of receipt.logs) {
  try {
    const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
    if (d.eventName === 'Created') agreementId = d.args.agreementId;
  } catch {}
}
console.log(`      agreement: ${agreementId}`);
console.log(`      createAgreement: https://sepolia.basescan.org/tx/${tx}`);

console.log('[2/3] attesting + crediting (2-of-2 attestors)…');
const { hash } = await attestAndCredit({
  rpcUrl: SEPOLIA.rpcUrl,
  mirror: SEPOLIA.mirror,
  agreementId,
  amountKobo: FUNDED,
  receiptNonce,
  expiry,
  attestorPks: SEPOLIA.attestorPks,
  senderPk: SEPOLIA.relayerPk,
  chainId: SEPOLIA.chainId,
});
console.log(`      attestAndCredit: https://sepolia.basescan.org/tx/${hash}`);

console.log('[3/3] verifying on-chain status…');
const status = await publicClient.readContract({
  address: SEPOLIA.escrow,
  abi: escrowAbi,
  functionName: 'statusOf',
  args: [agreementId],
});
const fundedAmount = await publicClient.readContract({
  address: SEPOLIA.escrow,
  abi: escrowAbi,
  functionName: 'fundedAmountOf',
  args: [agreementId],
});
console.log(`      status: ${status} (${status === 1 ? 'FUNDED ✓' : 'unexpected'}), fundedAmount: ${fundedAmount} kobo`);
console.log('done.');
