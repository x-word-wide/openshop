// Wallet-signed on-chain submission of a built dispute request.
// Assumes anvil is running on 127.0.0.1:8545. Deploys EscrowVault fresh, then:
//   1. buyer signs createAgreement (milestone ₦50,000, fee 100 bps, 7-day window)
//   2. admin (RECEIPT_MIRROR_ROLE) signs credit -> FUNDED
//   3. buildRaiseDisputeRequest(reason 'Late delivery') -> buyer signs raiseDispute
// State is read back on-chain with statusOf (NONE=0, FUNDED=1, DISPUTED=2).
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, http, zeroAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { buildRaiseDisputeRequest } from '../chat/disputes.mjs';

const rpc = process.env.RPC_URL || 'http://127.0.0.1:8545';
const art = JSON.parse(readFileSync(new URL('../../out/EscrowVault.sol/EscrowVault.json', import.meta.url), 'utf8'));
const abi = art.abi;
const bytecode = art.bytecode.object;

const admin = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const buyer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d');
const seller = privateKeyToAccount('0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a');

const publicClient = createPublicClient({ transport: http(rpc) });
const adminWallet = createWalletClient({ account: admin, transport: http(rpc) });
const buyerWallet = createWalletClient({ account: buyer, transport: http(rpc) });

const deployHash = await adminWallet.deployContract({ abi, bytecode, args: [admin.address] });
const deployed = await publicClient.waitForTransactionReceipt({ hash: deployHash });
const escrow = deployed.contractAddress;
console.log('EscrowVault deployed:', escrow);

// Milestone: ₦50,000 = 5,000,000 kobo; proofHash zero => no proof check on release.
const milestones = [{ amount: 5000000n, dueDateHash: '0x' + '0'.repeat(64), proofHash: '0x' + '0'.repeat(64), released: false }];
const termsHash = '0x' + '0'.repeat(64);
const hash = await buyerWallet.writeContract({
  address: escrow, abi, functionName: 'createAgreement',
  args: [buyer.address, seller.address, milestones, 100n, 7n * 86400n, termsHash],
});
const receipt = await publicClient.waitForTransactionReceipt({ hash });
const agreementId = receipt.logs[0].topics[1];
console.log('createAgreement tx:', hash);
console.log('  agreementId:', agreementId);
console.log('  fundedAmount:', (await publicClient.readContract({ address: escrow, abi, functionName: 'fundedAmountOf', args: [agreementId] })).toString());
console.log('  status before credit:', await publicClient.readContract({ address: escrow, abi, functionName: 'statusOf', args: [agreementId] }), '(0 = NONE)');

const nonce = '0x' + '0'.repeat(63) + '1';
const creditHash = await adminWallet.writeContract({ address: escrow, abi, functionName: 'credit', args: [agreementId, nonce] });
await publicClient.waitForTransactionReceipt({ hash: creditHash });
console.log('credit tx:', creditHash);
console.log('  status after credit:', await publicClient.readContract({ address: escrow, abi, functionName: 'statusOf', args: [agreementId] }), '(1 = FUNDED)');

const req = buildRaiseDisputeRequest({ agreementId, reason: 'Late delivery' });
console.log('built request:', req.signature, 'args:', req.args);
const disputeHash = await buyerWallet.writeContract({ address: escrow, abi, functionName: req.function, args: [agreementId] });
const disputeReceipt = await publicClient.waitForTransactionReceipt({ hash: disputeHash });
console.log('raiseDispute tx:', disputeHash, 'receipt:', disputeReceipt.status);
console.log('  status after raiseDispute:', await publicClient.readContract({ address: escrow, abi, functionName: 'statusOf', args: [agreementId] }), '(2 = DISPUTED)');
console.log('  version:', await publicClient.readContract({ address: escrow, abi, functionName: 'versionOf', args: [agreementId] }));
