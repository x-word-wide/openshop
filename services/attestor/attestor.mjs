// Off-chain attestor: signs the EIP-712 `FundsHeld` attestation (2-of-N) and credits
// the escrow via ReceiptMirrorAdapter.attestAndCredit. Ports the exact typehash/domain
// the contract uses (OZ EIP712 "OpenShop" v1).
import { hashTypedData, createWalletClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const mirrorAbi = JSON.parse(
  readFileSync(join(__dirname, '..', '..', 'web', 'abi', 'ReceiptMirrorAdapter.json'), 'utf8'),
);

const TYPES = {
  FundsHeld: [
    { name: 'agreementId', type: 'bytes32' },
    { name: 'amountKobo', type: 'uint256' },
    { name: 'receiptNonce', type: 'bytes32' },
    { name: 'expiry', type: 'uint256' },
  ],
};

export function fundsHeldDigest({ mirror, chainId, agreementId, amountKobo, receiptNonce, expiry }) {
  return hashTypedData({
    domain: { name: 'OpenShop', version: '1', chainId, verifyingContract: mirror },
    types: TYPES,
    primaryType: 'FundsHeld',
    message: { agreementId, amountKobo: BigInt(amountKobo), receiptNonce, expiry: BigInt(expiry) },
  });
}

// Zero-pad a small integer private key to 32 bytes (matches Foundry vm.addr/vm.sign).
export function padPk(hexNoPrefix) {
  return `0x${hexNoPrefix.padStart(64, '0')}`;
}

export function signFundsHeld(pk, digest) {
  return privateKeyToAccount(pk).sign({ hash: digest }); // 65-byte r||s||v
}

export async function attestAndCredit({
  rpcUrl,
  mirror,
  agreementId,
  amountKobo,
  receiptNonce,
  expiry,
  attestorPks,
  senderPk,
  chainId,
}) {
  const digest = fundsHeldDigest({ mirror, chainId, agreementId, amountKobo, receiptNonce, expiry });
  const sigs = await Promise.all(attestorPks.map((pk) => signFundsHeld(pk, digest)));

  const wallet = createWalletClient({
    account: privateKeyToAccount(senderPk),
    transport: http(rpcUrl),
  });
  const hash = await wallet.writeContract({
    address: mirror,
    abi: mirrorAbi,
    functionName: 'attestAndCredit',
    args: [agreementId, BigInt(amountKobo), receiptNonce, BigInt(expiry), sigs],
  });
  return { hash, digest, sigs };
}
