import { anchor } from './anchor-client.mjs';

const uniq = String(Date.now()).slice(-7);
const phone = '0801' + uniq;
const bvn = '222' + String(Date.now()).slice(-8);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. provision a fresh NUBAN (customer -> KYC -> account)
const customer = await anchor.createCustomer({
  fullName: { firstName: 'OpenShop', lastName: 'Test' },
  address: { addressLine_1: '1 Test Street', city: 'Lagos', state: 'Lagos', postalCode: '100001', country: 'NG' },
  email: `openshop-${uniq}@example.com`,
  phoneNumber: phone,
});
const cid = customer.data.id;
console.log('1. customer:', cid);

await anchor.verifyCustomer(cid, { bvn, dateOfBirth: '1990-01-01', gender: 'Male' });
console.log('2. KYC initiated');

let status = 'pending';
for (let i = 0; i < 6; i++) {
  await sleep(2000);
  const c = await anchor.getCustomer(cid);
  status = c?.data?.attributes?.verification?.status ?? 'unverified';
  if (status === 'approved') break;
}
console.log('   KYC status:', status);

const account = await anchor.createDepositAccount(cid);
const aid = account.data.id;
console.log('3. NUBAN account:', aid);
const num = await anchor.getAccountNumber(aid);
console.log('   NUBAN:', num?.data?.[0]?.attributes?.accountNumber);

// 2. BookTransfer from the funded Master account into the fresh NUBAN
const MASTER = '178670780689829-anc_acc';
const transfer = await anchor.bookTransfer({
  source: { id: MASTER, type: 'DepositAccount' },
  destination: { id: aid, type: 'DepositAccount' },
  amountKobo: 10_000, // ₦100
  reason: 'OpenShop real funding test',
  reference: `openshop-${uniq}`,
});
console.log('4. BookTransfer:', transfer?.data?.id, 'status', transfer?.data?.attributes?.status);

// 3. verify the NUBAN balance
await sleep(2000);
const bal = await anchor.getBalance(aid);
console.log('5. NUBAN balance after transfer:', bal?.data?.availableBalance, 'kobo (₦' + (Number(bal?.data?.availableBalance) / 100) + ')');
