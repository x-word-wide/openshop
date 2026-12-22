#!/usr/bin/env node
// Sync local-Anvil contract addresses into the clients after `forge script Deploy`.
// Anvil restarts reset nonces, so deterministic CREATE addresses shift between runs —
// web/.env.local, services/indexer/surfaces.mjs and mobile/src/contracts.ts must track
// whatever was just deployed. Usage: node scripts/sync-local-addresses.mjs (repo root)

import { readFileSync, writeFileSync } from 'node:fs';

const BROADCAST = 'broadcast/Deploy.s.sol/31337/run-latest.json';

const run = JSON.parse(readFileSync(BROADCAST, 'utf8'));
const byName = {};
for (const tx of run.transactions ?? []) {
  if (tx.transactionType === 'CREATE' && tx.contractAddress) {
    byName[tx.contractName] = tx.contractAddress.toLowerCase();
  }
}

let synced = 0;

// Contract name -> NEXT_PUBLIC_ env var in web/lib/contracts.ts. Names not listed here are skipped.
const KEYMAP = {
  EscrowVault: 'ESCROW', KYCRegistry: 'KYC', Resolver: 'RESOLVER', ProtocolConfig: 'CONFIG',
  PolicyAdapter: 'POLICY', FoodBarnVault: 'FOODBARN', ReceiptMirrorAdapter: 'MIRROR',
  SlotTrade: 'SLOTTRADE', HubRedemption: 'HUBREDEMPTION', Circle: 'CIRCLE', RentalVault: 'RENTAL',
  SwapVault: 'SWAP', TaskVault: 'TASK', SubscriptionVault: 'SUBSCRIPTION', BidCircle: 'BIDCIRCLE',
  StakeMarketFactory: 'STAKEFACTORY', StakeAMM: 'STAKEAMM', StakeTradePolicy: 'STAKEPOLICY',
  DealTemplateRegistry: 'DEALTEMPLATE', CountryBadge: 'COUNTRYBADGE', JurisdictionEscalationManager: 'JURISDICTION',
  OpenShopAccountFactory: 'ACCOUNTFACTORY', OpenShopPaymaster: 'PAYMASTER', ReputationStake: 'REPUTATIONSTAKE',
  AdminRegistry: 'ADMIN_REGISTRY' // also covers StakeSecondaryZone? no — separate below if needed 
};


// --- web/.env.local --------------------------------------------------------- // Rewrite existing NEXT_PUBLIC_* lines for contracts we know about; append any missing ones so the file stays complete as surfaces are added. 
{ const p = new URL('../web/.env.local', import.meta.url); let text = readFileSync(p, "utf8"); const missing = []; for (const [name, varName] of Object.entries(KEYMAP)) { if (!byName[name]) continue; // e.g. CountryBadge/Jurisdiction not in v1 deploy set — leave as-is. They're optional (isDeployed guards). Keep existing. 
    const re = new RegExp(`^NEXT_PUBLIC_${varName}=.*$`, "m"); if (re.test(text)) { text = text.replace(re, `NEXT_PUBLIC_${varName}=${byName[name]}`); synced++; } else missing.push([varName, byName[name]]); } if (missing.length) { text = text.replace(/\n*$/, "\n\n# Auto-appended by scripts/sync-local-addresses.mjs (newer contract surfaces).\n") + missing.map(([v,a]) => `NEXT_PUBLIC_${v}=${a}\n`).join(""); console.log(`sync-local-addresses appended ${missing.length} new vars to web/.env.local`); } writeFileSync(p, text.endsWith("\n") ? text : text + "\n"); } 

// --- services/indexer/surfaces.mjs ---------------------------------------- // ANVIL fallback map used when RPC_URL doesn't look like Sepolia. Keys mirror TABLE rows; extend BOTH lists together when adding surfaces. Replace only inside the ANVIL block so SEPOLIA-style entries elsewhere stay untouched. 
{ const p = new URL("../services/indexer/surfaces.mjs", import.meta.url); let text = readFileSync(p, "utf8"); const pairs = [["escrow","EscrowVault"],["foodbarn","FoodBarnVault"]]; // keep in sync with TABLE above! 
  const m = /const ANVIL\s*=\s*\{([\s\S]*?)\n?\};/.exec(text); if (!m) throw new Error("ANVIL block not found in surfaces.mjs"); let block = m[1]; for (const [key,name] of pairs) { if (!byName[name]) continue; // keep last hex literal on the line, drop any earlier ones from a previous buggy run 
    block = block.replace(new RegExp(`(\\b${key}:\\s*)(?:['\"]0x[0-9a-fA-F]{40}['\"])+`,"g"), (_,pre)=>`${pre}'${byName[name]}'`) ; synced++; } text = text.slice(0,m.index)+text.slice(m.index).replace(/const ANVIL\s*=\s*\{[\s\S]*?\n?\};/, ()=>`const ANVIL = {\n${block.replace(/,\s*$/,"")}\n};`); writeFileSync(p,text); } 

// --- mobile/src/contracts.ts ---------------------------------------------- // Same idea: rewrite the CONTRACTS map (camelCase keys -> contract names). Mobile defaults to Base Sepolia in git; dev.sh runs this so a local build talks to anvil. Restore via git checkout for Sepolia. 
{ const p = new URL('../mobile/src/contracts.ts', import.meta.url); let text = readFileSync(p, 'utf8'); const start = text.indexOf('export const CONTRACTS'); const end = text.indexOf('};', start) + 2; if (start < 0 || end < start) throw new Error('CONTRACTS block not found in mobile/src/contracts.ts'); let block = text.slice(start, end); const keymap = { escrow:'EscrowVault', kyc:'KYCRegistry', resolver:'Resolver', config:'ProtocolConfig', policy:'PolicyAdapter', foodbarn:'FoodBarnVault', mirror:'ReceiptMirrorAdapter', slotTrade:'SlotTrade', hubRedemption:'HubRedemption', circle:'Circle' }; for (const [k,n] of Object.entries(keymap)) { if (!byName[n]) continue; block = block.replace(new RegExp(`(\\b${k}:\\s*)"0x[0-9a-fA-F]{40}"`, 'g'), (_, pre) => `${pre}"${byName[n]}"`); synced++; } writeFileSync(p, text.slice(0,start) + block + text.slice(end)); } 

console.log(`sync-local-addresses OK — ${Object.keys(byName).length} contracts broadcast; ${synced} client refs updated.`); 

