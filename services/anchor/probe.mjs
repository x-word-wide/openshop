import { anchor } from './anchor-client.mjs';

const accounts = await anchor.listAccounts();
const data = accounts?.data ?? [];
console.log('org accounts:', data.length);
for (const a of data.slice(0, 10)) {
  const attrs = a.attributes ?? {};
  console.log(`  - ${a.id}  type=${a.type}  status=${attrs.status}  name=${attrs.accountName ?? ''}`);
}
