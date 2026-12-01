// LIVE Base Sepolia fiat flow: provision NUBAN → BookTransfer ₦ → detect inbound →
// 2-of-2 attest → escrow FUNDED. Real Anchor sandbox money on the real Sepolia chain.
//
// Usage: node services/attestor/sepolia-live.mjs
import {
  createWalletClient, createPublicClient, http, defineChain, decodeEventLog,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SEPOLIA, ANCHOR_MASTER_ACCOUNT } from '../config.mjs';
import { anchor } from '../anchor/anchor-client.mjs';
import { watchForFunding } from './watch.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const escrowAbi = JSON.parse(readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'EscrowVault.json'), 'utf8'));

const chain = defineChain({
  id: SEPOLIA.chainId, name: SEPOLIA.name,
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function provisionNuban() {
  const uniq = String(Date.now()).slice(-7);
  const customer = await anchor.createCustomer({
    fullName: { firstName: 'OpenShop', lastName: 'Sepolia' },
    address: { addressLine_1: '1 Test Street', city: 'Lagos', state: 'Lagos', postalCode: '100001', country: 'NG' },
    email: `sepolia-${uniq}@example.com`,
    phoneNumber: '0801' + uniq,
  });
  const cid = customer.data.id;
  await anchor.verifyCustomer(cid, { bvn: '222' + String(Date.now()).slice(-8), dateOfBirth: '1990-01-01', gender: 'Male' });
  let status = 'pending';
  for (let i = 0; i < 6; i++) {
    await sleep(2000);
    const c = await anchor.getCustomer(cid);
    status = c?.data?.attributes?.verification?.status ?? 'unverified';
    if (status === 'approved') break;
  }
  if (status !== 'approved') throw new Error(`KYC not approved (${status})`);
  const account = await anchor.createDepositAccount(cid);
  const accountId = account.data.id;
  let nuban;
  for (let i = 0; i < 5; i++) {
    await sleep(1500);
    const num = await anchor.getAccountNumber(accountId);
    nuban = num?.data?.[0]?.attributes?.accountNumber;
    if (nuban) break;
  }
  return { accountId, nuban };
}

console.log('[1/6] provisioning NUBAN…');
const { accountId, nuban } = await provisionNuban();
console.log('      account:', accountId, 'NUBAN:', nuban);

console.log('[2/6] creating agreement on Sepolia…');
const tx = await wallet.writeContract({
  address: SEPOLIA.escrow, abi: escrowAbi, functionName: 'createAgreement',
  args: [buyer.address, SELLER, [{ amount: MILESTONE, dueDateHash: ZERO, proofHash: ZERO, released: false }], FEE_BPS, 604800n, ZERO],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
let agreementId;
for (const log of receipt.logs) {
  try { const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics }); if (d.eventName === 'Created') agreementId = d.args.agreementId; } catch {}
}
console.log('      agreement:', agreementId);

console.log('[3/6] funding NUBAN ₦100 from Anchor Master…');
const transfer = await anchor.bookTransfer({
  source: { id: ANCHOR_MASTER_ACCOUNT, type: 'DepositAccount' },
  destination: { id: accountId, type: 'DepositAccount' },
  amountKobo: Number(FUNDED), reason: 'OpenShop Sepolia live', reference: `sepolia-${String(Date.now()).slice(-7)}`,
});
console.log('      transfer:', transfer?.data?.id, transfer?.data?.attributes?.status);

console.log('[4/6] watching Anchor for the inbound credit…');
const result = await watchForFunding({
  accountId, agreementId, amountKobo: FUNDED,
  receiptNonce: `0x${randomBytes(32).toString('hex')}`,
  expiry: Math.floor(Date.now() / 1000) + 3600,
  mirror: SEPOLIA.mirror, chainId: SEPOLIA.chainId,
  attestorPks: SEPOLIA.attestorPks, senderPk: SEPOLIA.relayerPk, rpcUrl: SEPOLIA.rpcUrl,
  pollMs: 2000, maxPolls: 30,
});
if (!result) {
  console.log('      ⚠️ no credit detected within window');
  process.exit(1);
}
console.log(`      detected ${result.detected.reference} after ${result.polls} polls`);
console.log('      attestAndCredit tx:', result.hash);

console.log('[5/6] verifying on-chain status…');
const status = await publicClient.readContract({ address: SEPOLIA.escrow, abi: escrowAbi, functionName: 'statusOf', args: [agreementId] });
const fundedAmount = await publicClient.readContract({ address: SEPOLIA.escrow, abi: escrowAbi, functionName: 'fundedAmountOf', args: [agreementId] });
console.log(`      status: ${status} (${status === 1 ? 'FUNDED ✓' : 'unexpected'}), fundedAmount: ${fundedAmount} kobo`);

console.log('[6/6] done.');
console.log(`      createAgreement: https://sepolia.basescan.org/tx/${tx}`);
console.log(`      attestAndCredit: https://sepolia.basescan.org/tx/${result.hash}`);
