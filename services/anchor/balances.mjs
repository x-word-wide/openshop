import { anchor } from './anchor-client.mjs';

const accounts = await anchor.listAccounts();
const data = accounts?.data ?? [];
console.log('org accounts:', data.length);
for (const a of data) {
  try {
    const bal = await anchor.getBalance(a.id);
    const d = bal?.data ?? {};
    console.log(`  ${a.id}  name=${a.attributes?.accountName ?? ''}  available=${d.availableBalance ?? '?'} ledger=${d.ledgerBalance ?? '?'}`);
  } catch (e) {
    console.log(`  ${a.id}  balance error: ${e.message}`);
  }
}
