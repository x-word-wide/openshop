// Full attestor-loop demo: deploy, create agreement, then watchForFunding (simulated
// inbound) → attest → credit → FUNDED. Self-contained.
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

// create agreement
const tx = await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'createAgreement', args: [deployer.address, SELLER, [{ amount: 9900n, dueDateHash: ZERO, proofHash: ZERO, released: false }], 100n, 604800n, ZERO] });
const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
let agreementId;
for (const log of receipt.logs) { try { const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics }); if (d.eventName === 'Created') agreementId = d.args.agreementId; } catch {} }
console.log('agreement:', agreementId, 'status(before):', await publicClient.readContract({ address: escrow, abi: escrowAbi, functionName: 'statusOf', args: [agreementId] }));

// watch (simulated inbound) → attest → credit
let polls = 0;
const simulatedInbound = async () => (++polls >= 2 ? { reference: 'anc_tx_simulated' } : null);
const nonce = '0x' + '2'.repeat(64);
const result = await watchForFunding({
  accountId: 'anc_acc_demo', agreementId, amountKobo: 10000, receiptNonce: nonce,
  expiry: Math.floor(Date.now() / 1000) + 3600, mirror, chainId: CHAIN_ID,
  attestorPks: [PK1, PK2], senderPk: DEPLOYER_PK, rpcUrl: RPC,
  inboundSource: simulatedInbound, pollMs: 300,
});
console.log('watch result:', result ? `detected after ${result.polls} polls, tx ${result.hash}` : 'no funding');

const status = await publicClient.readContract({ address: escrow, abi: escrowAbi, functionName: 'statusOf', args: [agreementId] });
console.log('status(after):', status, status === 1 ? '(FUNDED ✓)' : '(unexpected)');
