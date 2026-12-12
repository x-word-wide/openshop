#!/usr/bin/env node
// Tests for the KYC verifier HTTP server.

import { createPublicClient, http, keccak256, encodePacked } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { foundry } from 'viem/chains';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';

const RPC_URL = process.env.KYC_RPC_URL || 'http://localhost:8545';
const REGISTRY_ADDRESS = process.env.KYC_REGISTRY;
const VERIFIER_PK = process.env.KYC_VERIFIER_PRIVATE_KEY || '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const TEST_ACCOUNT = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

const chain = foundry;
const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });
const account = privateKeyToAccount(VERIFIER_PK);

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

function deriveNullifier(identityProof) {
  if (/^0x[0-9a-fA-F]{64}$/.test(identityProof)) {
    return identityProof;
  }
  return keccak256(encodePacked(['string'], [identityProof]));
}

describe('KYC verifier', () => {
  let server;
  let baseUrl;

  before(async () => {
    // Start the server in a subprocess
    const { spawn } = await import('node:child_process');
    server = spawn('node', ['services/kyc/http.mjs'], {
      env: {
        ...process.env,
        KYC_PORT: '3014',
        KYC_RPC_URL: RPC_URL,
        KYC_REGISTRY: REGISTRY_ADDRESS,
        KYC_VERIFIER_PRIVATE_KEY: VERIFIER_PK,
      },
      stdio: 'pipe',
    });

    // Wait for server to start
    await new Promise((resolve) => {
      server.stdout.on('data', (data) => {
        if (data.toString().includes('openshop-kyc on')) {
          resolve();
        }
      });
    });

    baseUrl = 'http://127.0.0.1:3014';
  });

  after(() => {
    if (server) server.kill();
  });

  it('health check', async () => {
    const res = await fetch(`${baseUrl}/healthz`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.ok, true);
    assert.strictEqual(body.server, 'openshop-kyc');
  });

  it('derive nullifier from string', async () => {
    const res = await fetch(`${baseUrl}/kyc/derive-nullifier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identityProof: 'bvn:12345678901' }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(body.nullifier);
    assert.ok(/^0x[0-9a-fA-F]{64}$/.test(body.nullifier));
  });

  it('derive nullifier from bytes32', async () => {
    const nullifier = '0x' + '1'.repeat(64);
    const res = await fetch(`${baseUrl}/kyc/derive-nullifier`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identityProof: nullifier }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.nullifier, nullifier);
  });

  it('set KYC record', async () => {
    const nullifier = deriveNullifier('test:bvn:99999999999');
    const res = await fetch(`${baseUrl}/kyc/set`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identityProof: 'test:bvn:99999999999',
        tier: 1,
        countryCode: 'NG',
      }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(body.txHash);
    assert.strictEqual(body.status, 'success');
  });

  it('check nullifier is verified', async () => {
    const nullifier = deriveNullifier('test:bvn:99999999999');
    const res = await fetch(`${baseUrl}/kyc/is-nullifier-verified?nullifier=${nullifier}`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.verified, true);
  });

  it('link account to nullifier', async () => {
    const nullifier = deriveNullifier('test:bvn:99999999999');
    const res = await fetch(`${baseUrl}/kyc/link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        account: TEST_ACCOUNT,
        nullifier,
      }),
    });
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.ok(body.txHash);
    assert.strictEqual(body.status, 'success');
  });

  it('check account is verified', async () => {
    const res = await fetch(`${baseUrl}/kyc/is-verified?account=${TEST_ACCOUNT}`);
    assert.strictEqual(res.status, 200);
    const body = await res.json();
    assert.strictEqual(body.verified, true);
  });

  it('reject invalid tier', async () => {
    const res = await fetch(`${baseUrl}/kyc/set`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identityProof: 'test:bvn:88888888888',
        tier: 0,
        countryCode: 'NG',
      }),
    });
    assert.strictEqual(res.status, 400);
  });

  it('reject invalid country code', async () => {
    const res = await fetch(`${baseUrl}/kyc/set`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identityProof: 'test:bvn:88888888888',
        tier: 1,
        countryCode: 'Nigeria',
      }),
    });
    assert.strictEqual(res.status, 400);
  });
});