// End-to-end attestor demo: deploy EscrowVault + ReceiptMirrorAdapter, create an
// agreement, then run the OFF-CHAIN attestor (EIP-712 sign + on-chain credit) and
// verify the escrow reaches FUNDED. Run against a local Anvil.
import {
  createWalletClient,
  createPublicClient,
  http,
  defineChain,
  decodeEventLog,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { attestAndCredit, fundsHeldDigest, padPk } from './attestor.mjs';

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
  id: CHAIN_ID,
  name: 'Anvil',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
});

function bytecode(contract) {
  return execSync(`forge inspect ${contract} bytecode`, { cwd: join(__dirname, '..', '..') }).toString().trim();
}

const deployer = privateKeyToAccount(DEPLOYER_PK);
const wallet = createWalletClient({ account: deployer, chain: anvil, transport: http(RPC) });
const publicClient = createPublicClient({ chain: anvil, transport: http(RPC) });

console.log('deployer:', deployer.address);
console.log('attestor 1:', privateKeyToAccount(PK1).address);
console.log('attestor 2:', privateKeyToAccount(PK2).address);

// 1. deploy (deployContract returns the tx hash; the address is in the receipt)
const escrowHash = await wallet.deployContract({
  abi: escrowAbi,
  bytecode: bytecode('src/EscrowVault.sol:EscrowVault'),
  args: [deployer.address],
});
const escrowReceipt = await publicClient.waitForTransactionReceipt({ hash: escrowHash });
const escrow = escrowReceipt.contractAddress;
console.log('1. EscrowVault:', escrow);

const mirrorHash = await wallet.deployContract({
  abi: mirrorAbi,
  bytecode: bytecode('src/ReceiptMirrorAdapter.sol:ReceiptMirrorAdapter'),
  args: [escrow, [privateKeyToAccount(PK1).address, privateKeyToAccount(PK2).address]],
});
const mirrorReceipt = await publicClient.waitForTransactionReceipt({ hash: mirrorHash });
const mirror = mirrorReceipt.contractAddress;
console.log('   ReceiptMirrorAdapter:', mirror);

// 2. grant RECEIPT_MIRROR_ROLE to the mirror, revoke from deployer
const mirrorRole = await publicClient.readContract({
  address: escrow, abi: escrowAbi, functionName: 'RECEIPT_MIRROR_ROLE',
});
await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'grantRole', args: [mirrorRole, mirror] });
await wallet.writeContract({ address: escrow, abi: escrowAbi, functionName: 'revokeRole', args: [mirrorRole, deployer.address] });
console.log('2. mirror wired as sole credit authority');

// 3. create agreement (buyer = deployer)
const milestone = [{ amount: 9900n, dueDateHash: ZERO, proofHash: ZERO, released: false }];
const tx = await wallet.writeContract({
  address: escrow,
  abi: escrowAbi,
  functionName: 'createAgreement',
  args: [deployer.address, SELLER, milestone, 100n, 604800n, ZERO],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
let agreementId;
for (const log of receipt.logs) {
  try {
    const d = decodeEventLog({ abi: escrowAbi, data: log.data, topics: log.topics });
    if (d.eventName === 'Created') agreementId = d.args.agreementId;
  } catch {}
}
console.log('3. agreementId:', agreementId);

// 4. cross-check the EIP-712 digest matches the contract's
const nonce = '0x' + '1'.repeat(64);
const expiry = Math.floor(Date.now() / 1000) + 3600;
const myDigest = fundsHeldDigest({ mirror, chainId: CHAIN_ID, agreementId, amountKobo: 10000, receiptNonce: nonce, expiry });
const contractDigest = await publicClient.readContract({
  address: mirror, abi: mirrorAbi, functionName: 'fundsHeldDigest',
  args: [agreementId, 10000n, nonce, BigInt(expiry)],
});
console.log('4. digest match:', myDigest === contractDigest ? 'YES ✓' : `NO ✗ ${myDigest} vs ${contractDigest}`);

// 5. attest + credit via the off-chain attestor
const { hash } = await attestAndCredit({
  rpcUrl: RPC, mirror, agreementId, amountKobo: 10000, receiptNonce: nonce, expiry,
  attestorPks: [PK1, PK2], senderPk: DEPLOYER_PK, chainId: CHAIN_ID,
});
console.log('5. attestAndCredit tx:', hash);

// 6. verify escrow FUNDED
const status = await publicClient.readContract({
  address: escrow, abi: escrowAbi, functionName: 'statusOf', args: [agreementId],
});
console.log('6. escrow status:', status, status === 1 ? '(FUNDED ✓)' : '(unexpected)');
