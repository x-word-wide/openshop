#!/usr/bin/env node
// OpenShop KYC verifier HTTP server — derives nullifiers from identity documents and
// writes KYC records to the on-chain KYCRegistry.
//
// The verifier service is the bridge between off-chain identity verification (BVN/NIN,
// documents, etc.) and on-chain privacy-preserving identity (nullifier + tier + country).
//
// Flow:
//   1. Client submits identity proof (BVN/NIN hash, document hash, etc.)
//   2. Service derives nullifier = keccak256(identity_proof)
//   3. Service calls setKyc(nullifier, tier, countryCode) on KYCRegistry
//   4. Service calls linkAccount(account, nullifier) to bind smart account
//
// The service holds the VERIFIER_ROLE key and signs transactions on behalf of the verifier.
//
// Env:
//   KYC_PORT (default 3014), KYC_HOST (default 127.0.0.1)
//   KYC_RPC_URL (default http://localhost:8545)
//   KYC_REGISTRY (deployed KYCRegistry address)
//   KYC_VERIFIER_PRIVATE_KEY (private key with VERIFIER_ROLE)
//   KYC_SESSION_TTL_MS (default 7 days)
//
// Run: node services/kyc/http.mjs

import { createServer } from 'node:http';
import crypto from 'node:crypto';
import { createPublicClient, http, createWalletClient, keccak256, encodePacked } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';

const PORT = Number(process.env.KYC_PORT || 3014);
const HOST = process.env.KYC_HOST || '127.0.0.1';
const RPC_URL = process.env.KYC_RPC_URL || 'http://localhost:8545';
const REGISTRY_ADDRESS = process.env.KYC_REGISTRY;
const VERIFIER_PK = process.env.KYC_VERIFIER_PRIVATE_KEY;
const SESSION_TTL_MS = Number(process.env.KYC_SESSION_TTL_MS || 7 * 24 * 60 * 60 * 1000);
const MAX_BODY = 64 * 1024;

if (!REGISTRY_ADDRESS) throw new Error('KYC_REGISTRY env var required');
if (!VERIFIER_PK) throw new Error('KYC_VERIFIER_PRIVATE_KEY env var required');

// --------------------------------------------------------------------------- viem clients

const chain = foundry;
const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });
const account = privateKeyToAccount(VERIFIER_PK);
const walletClient = createWalletClient({ account, chain, transport: http(RPC_URL) });

const KYC_REGISTRY_ABI = [
  {
    inputs: [{ name: 'nullifier', type: 'bytes32' }, { name: 'tier', type: 'uint8' }, { name: 'countryCode', type: 'bytes2' }],
    name: 'setKyc',
    outputs: [],
    type: 'function',
  },
  {
    inputs: [{ name: 'account', type: 'address' }, { name: 'nullifier', type: 'bytes32' }],
    name: 'linkAccount',
    outputs: [],
    type: 'function',
  },
  {
    inputs: [{ name: 'nullifier', type: 'bytes32' }],
    name: 'isVerified',
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ name: 'account', type: 'address' }],
    name: 'isVerifiedAccount',
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
];

// --------------------------------------------------------------------------- helpers

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '86400');
}

function send(res, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(text);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBody(req);
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('invalid JSON body');
  }
}

function clientIp(req) {
  return req.socket?.remoteAddress || 'unknown';
}

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;

function isAddress(v) {
  return typeof v === 'string' && ADDRESS_RE.test(v);
}
function isBytes32(v) {
  return typeof v === 'string' && BYTES32_RE.test(v);
}

// --------------------------------------------------------------------------- nullifier derivation

/// Derive a nullifier from identity proof. In production, this would be a ZK proof or
/// a hash of verified identity documents (BVN/NIN). For now, we accept a pre-hashed
/// nullifier or derive it from a provided identity string.
function deriveNullifier(identityProof) {
  if (isBytes32(identityProof)) {
    return identityProof;
  }
  // Derive from string (e.g., "bvn:12345678901" or "nin:9876543210")
  return keccak256(encodePacked(['string'], [identityProof]));
}

// --------------------------------------------------------------------------- server

const server = createServer(async (req, res) => {
  setCors(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;

  try {
    // -- health
    if (path === '/healthz') {
      return send(res, 200, { ok: true, server: 'openshop-kyc', registry: REGISTRY_ADDRESS });
    }

    // -- check if account is verified
    if (req.method === 'GET' && path === '/kyc/is-verified') {
      const account = url.searchParams.get('account');
      if (!isAddress(account)) {
        return send(res, 400, { error: 'account (address) required' });
      }
      const verified = await publicClient.readContract({
        address: REGISTRY_ADDRESS,
        abi: KYC_REGISTRY_ABI,
        functionName: 'isVerifiedAccount',
        args: [account],
      });
      return send(res, 200, { account, verified });
    }

    // -- check if nullifier is verified
    if (req.method === 'GET' && path === '/kyc/is-nullifier-verified') {
      const nullifier = url.searchParams.get('nullifier');
      if (!isBytes32(nullifier)) {
        return send(res, 400, { error: 'nullifier (bytes32) required' });
      }
      const verified = await publicClient.readContract({
        address: REGISTRY_ADDRESS,
        abi: KYC_REGISTRY_ABI,
        functionName: 'isVerified',
        args: [nullifier],
      });
      return send(res, 200, { nullifier, verified });
    }

    // -- set KYC record (verifier only)
    if (req.method === 'POST' && path === '/kyc/set') {
      const body = await readJson(req);
      const { identityProof, tier, countryCode } = body;

      if (!identityProof) {
        return send(res, 400, { error: 'identityProof required (bytes32 nullifier or string)' });
      }
      if (typeof tier !== 'number' || tier < 1 || tier > 255) {
        return send(res, 400, { error: 'tier must be 1-255' });
      }
      if (typeof countryCode !== 'string' || countryCode.length !== 2) {
        return send(res, 400, { error: 'countryCode must be 2-char ISO 3166-1 alpha-2' });
      }

      const nullifier = deriveNullifier(identityProof);
      const countryBytes = `0x${Buffer.from(countryCode, 'utf8').toString('hex')}`;

      const hash = await walletClient.writeContract({
        address: REGISTRY_ADDRESS,
        abi: KYC_REGISTRY_ABI,
        functionName: 'setKyc',
        args: [nullifier, tier, countryBytes],
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      return send(res, 200, { nullifier, tier, countryCode, txHash: hash, status: receipt.status });
    }

    // -- link account to nullifier (verifier only)
    if (req.method === 'POST' && path === '/kyc/link') {
      const body = await readJson(req);
      const { account, nullifier } = body;

      if (!isAddress(account)) {
        return send(res, 400, { error: 'account (address) required' });
      }
      if (!isBytes32(nullifier)) {
        return send(res, 400, { error: 'nullifier (bytes32) required' });
      }

      const hash = await walletClient.writeContract({
        address: REGISTRY_ADDRESS,
        abi: KYC_REGISTRY_ABI,
        functionName: 'linkAccount',
        args: [account, nullifier],
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      return send(res, 200, { account, nullifier, txHash: hash, status: receipt.status });
    }

    // -- derive nullifier from identity proof (read-only, for client-side use)
    if (req.method === 'POST' && path === '/kyc/derive-nullifier') {
      const body = await readJson(req);
      const { identityProof } = body;

      if (!identityProof) {
        return send(res, 400, { error: 'identityProof required' });
      }

      const nullifier = deriveNullifier(identityProof);
      return send(res, 200, { nullifier });
    }

    send(res, 404, { error: 'not found' });
  } catch (err) {
    console.error('KYC server error:', err);
    send(res, 500, { error: err.message || 'internal error' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`openshop-kyc on http://${HOST}:${PORT} — registry ${REGISTRY_ADDRESS} (rpc ${RPC_URL})`);
});