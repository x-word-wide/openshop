// Surface registry for the indexer — one entry per deployed contract the scanner watches.
// Address resolution is env-first (per-contract override), then the active chain's
// defaults, then 0x0 = skipped (not yet deployed). Extend `TABLE` as deploy gate #1 lands
// the deal-kind + Stake vaults; no other file needs to change.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { SEPOLIA } from '../config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ABI_DIR = join(__dirname, '..', '..', 'web', 'abi');
export const ZERO = '0x0000000000000000000000000000000000000000';

// [surface name, env key, ABI file] — names match web/lib/contracts.ts registry keys.
const TABLE = [
  ['escrow', 'ESCROW', 'EscrowVault.json'],
  ['foodbarn', 'FOODBARN', 'FoodBarnVault.json'],
  ['mirror', 'MIRROR', 'ReceiptMirrorAdapter.json'],
  ['kyc', 'KYC', 'KYCRegistry.json'],
  ['resolver', 'RESOLVER', 'Resolver.json'],
  ['config', 'CONFIG', 'ProtocolConfig.json'],
  ['policy', 'POLICY', 'PolicyAdapter.json'],
  ['slotTrade', 'SLOTTRADE', 'SlotTrade.json'],
  ['hubRedemption', 'HUBREDEMPTION', 'HubRedemption.json'],
  ['circle', 'CIRCLE', 'Circle.json'],
  ['rental', 'RENTAL', 'RentalVault.json'],
  ['swap', 'SWAP', 'SwapVault.json'],
  ['task', 'TASK', 'TaskVault.json'],
  ['subscription', 'SUBSCRIPTION', 'SubscriptionVault.json'],
  ['bidCircle', 'BIDCIRCLE', 'BidCircle.json'],
  ['stakeFactory', 'STAKEFACTORY', 'StakeMarketFactory.json'],
  ['stakeAmm', 'STAKEAMM', 'StakeAMM.json'],
  ['stakePolicy', 'STAKEPOLICY', 'StakeTradePolicy.json'],
  ['dealTemplate', 'DEALTEMPLATE', 'DealTemplateRegistry.json'],
  ['countryBadge', 'COUNTRYBADGE', 'CountryBadge.json'],
  ['jurisdiction', 'JURISDICTION', 'JurisdictionEscalationManager.json'],
  ['accountFactory', 'ACCOUNTFACTORY', 'OpenShopAccountFactory.json'],
  ['paymaster', 'PAYMASTER', 'OpenShopPaymaster.json'],
  ['reputationStake', 'REPUTATIONSTAKE', 'ReputationStake.json'],
];

// Deterministic Anvil addresses from `forge script Deploy` (matches web/lib/contracts.ts).
const ANVIL = {








  escrow: '0xe7f1725e7734ce288f8367e1bb143e90bb3f0512',
  foodbarn: '0x0165878a594ca255338adfa4d48449f69242eb8f'
};

/// Active chain: `CHAIN=sepolia` (or an RPC_URL pointing at Sepolia) selects the live
/// defaults from config.mjs; otherwise the local-Anvil defaults are used.
function chain() {
  if (process.env.CHAIN) return process.env.CHAIN.toLowerCase();
  return (process.env.RPC_URL ?? '').includes('sepolia') ? 'sepolia' : 'local';
}

function defaultAddress(name) {
  return chain() === 'sepolia' ? SEPOLIA[name] ?? ZERO : ANVIL[name] ?? ZERO;
}

/// All registered surfaces (ABI + resolved address).
export function surfaces() {
  return TABLE.map(([name, envKey, abiFile]) => ({
    name,
    abi: JSON.parse(readFileSync(join(ABI_DIR, abiFile), 'utf8')),
    address: process.env[envKey] ?? defaultAddress(name),
  }));
}

/// Deployed surfaces only (non-zero address) — what the scanner actually watches.
export function targets() {
  return surfaces().filter((s) => s.address && s.address !== ZERO);
}

export default { surfaces, targets, ZERO }
