// Complete real-money flow: deploy on Anvil, create a ₦100 agreement, then watch the REAL
// Anchor NUBAN (funded via BookTransfer) → detect inbound → attest → credit → FUNDED.
import {
  createWalletClient, createPublicClient, http, defineChain, decodeEventLog,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { padPk } from './attestor.mjs';
import { watchForFunding } from './watch.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const escrowAbi = JSON.parse(readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'EscrowVault.json'), 'utf8'));
const mirrorAbi = JSON.parse(readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'ReceiptMirrorAdapter.json'), 'utf8'));

const RPC = 'http://localhost:8545';
const CHAIN_ID = 31337;
const DEPLOYER_PK = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const PK1 = padPk('A11CE');
const PK2 = padPk('B0B');
const SELLER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const ZERO = '0x' + '0'.repeat(64);

// The REAL funded NUBAN (from the BookTransfer step).
const NUBAN_ACCOUNT = process.env.NUBAN_ACCOUNT ?? '17961326979796-anc_acc';

const anvil = defineChain({
  id: CHAIN_ID, name: 'Anvil', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});
const bytecode = (c) => execSync(`forge inspect ${c} bytecode`, { cwd: join(__dirname, '..', '..') }).toString().trim();

const deployer = privateKeyToAccount(DEPLOYER_PK);
const wallet = createWalletClient({ account: deployer, chain: anvil, transport: http(RPC) });
const publicClient = createPublicClient({ chain: anvil, transport: http(RPC) });

// deploy
const escrow = (await publicClient.waitForTransactionReceipt({ hash: await wallet.deployContract({ abi: escrowAbi, bytecode: bytecode('src/EscrowVault.sol:EscrowVault'), args: [deployer.address] }) })).contractAddress;
const mirror = (await publicClient.waitForTransactionReceipt({ hash: await wallet.deployContract({ abi: mirrorAbi, bytecode: bytecode('src/ReceiptMirrorAdapter.sol:ReceiptMirrorAdapter'), args: [escrow, [privateKeyToAccount(PK1).address, privateKeyToAccount(PK2).address]] }) })).contractAddress;
const role = await publicClient.readContract({ address: escrow, abi: escrowAbi, functionName: 'RECEIPT_MIRROR_ROLE' });
await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'grantRole', args: [role, mirror] });
await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'revokeRole', args: [role, deployer.address] });

// create agreement: milestone 9,900 + 100 bps fee → fundedAmount 10,000 kobo (₦100)
const tx = await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'createAgreement', args: [deployer.address, SELLER, [{ amount: 9900n, dueDateHash: ZERO, proofHash: ZERO, released: false }], 100n, 604800n, ZERO] });
const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
let agreementId;
for (const log of receipt.logs) { try { const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics }); if (d.eventName === 'Created') agreementId = d.args.agreementId; } catch {} }
console.log('agreement:', agreementId, 'fundedAmount:', await publicClient.readContract({ address: escrow, abi: escrowAbi, functionName: 'fundedAmountOf', args: [agreementId] }));

// watch the REAL NUBAN for the ₦100 credit → attest → credit the escrow
const result = await watchForFunding({
  accountId: NUBAN_ACCOUNT,
  agreementId,
  amountKobo: 10000,
  receiptNonce: '0x' + '3'.repeat(64),
  expiry: Math.floor(Date.now() / 1000) + 3600,
  mirror, chainId: CHAIN_ID,
  attestorPks: [PK1, PK2], senderPk: DEPLOYER_PK, rpcUrl: RPC,
  pollMs: 1000, maxPolls: 30,
});
console.log('watch result:', result ? `detected "${result.detected.reference}" after ${result.polls} polls, tx ${result.hash}` : 'no funding detected');

const status = await publicClient.readContract({ address: escrow, abi: escrowAbi, functionName: 'statusOf', args: [agreementId] });
console.log('escrow status:', status, status === 1 ? '(FUNDED ✓ — real Anchor money attested + credited on-chain)' : '(unexpected)');
