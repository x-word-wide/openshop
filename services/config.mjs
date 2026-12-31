// Single source of truth for the Base Sepolia fiat-rail wiring (attestor + webhook + watcher).
//
// ⚠️ SECURITY: att[1] ("open-shop-oracle") is a DETERMINISTIC TEST KEY derived from a
// public string (see Deploy.s.sol: `vm.addr(uint256(keccak256("open-shop-oracle")))`).
// That is fine on testnet. For MAINNET it MUST be replaced with a real, secret-backed
// oracle signer (HSM/KMS), and the deployer / oracle / relayer keys must be three
// separate identities.
import { keccak256, toHex } from 'viem';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

function envVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const text = readFileSync(join(__dirname, '..', '.env'), 'utf8');
    const m = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    return m ? m[1].trim() : undefined;
  } catch {
    return undefined;
  }
}

const DEPLOY_PK = envVar('DEPLOY_PRIVATE_KEY');
// att[1] private key = uint256(keccak256("open-shop-oracle")) — matches Deploy.s.sol.
const ORACLE_PK = keccak256(toHex('open-shop-oracle'));

/// First block where the canonical Base Sepolia deployment's contracts exist
/// (min of all contract creation blocks, see docs/DEPENDENCIES.md). Historical
/// scans start here instead of block 0.
export const SEPOLIA_DEPLOY_BLOCK = 66_070_578n;

export const SEPOLIA = {
  chainId: 84532,
  name: 'Base Sepolia',
  rpcUrl: 'https://sepolia.base.org',
  escrow: '0xFb128C555925B39D12C6119283103A4777bb3B00',
  kyc: '0xFEA95aAacC1433aa01967DCD4aF7b1CEdB67dD7e',
  resolver: '0xc341c46B707008c63cF5990eef5Cd0704923a253',
  config: '0x14ca0C0c7Bf095bc4AF2255c2b62Fa886C092aC8',
  policy: '0x9D313e335Dd59EbEAb17B404Ca31A3d1DfdDBF55',
  mirror: '0x1CA1eF8fFe5a57b16746E55807D242Cf9D81D8fD',
  foodbarn: '0x73f1741268974233C7fF08273B491f84cf9305E0',
  slotTrade: '0xd167B5CD6835898465e49A0523e7a7d1816ef772',
  hubRedemption: '0x42Eb3C4D3f1ce0c4B20D2FA756ddDD2699932B6A',
  circle: '0xe64dF971e57c8333F677BB6c6e2bc80B047AAADA',
  // 2-of-2 attestors (mirror's `attestors` array order: [deployer, oracle]).
  attestorPks: [DEPLOY_PK, ORACLE_PK],
  // Relayer that broadcasts `attestAndCredit` (ungated — needs gas only).
  relayerPk: DEPLOY_PK,
  // Test buyer = deployer (holds the Sepolia gas).
  buyerPk: DEPLOY_PK,
};

// Anchor funded platform accounts (sandbox).
export const ANCHOR_MASTER_ACCOUNT = '178670780689829-anc_acc'; // ₦9,950
export const ANCHOR_SETTLEMENT_ACCOUNT = '178670780629928-anc_acc'; // ₦39,900
