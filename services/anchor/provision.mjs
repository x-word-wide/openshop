import { anchor } from './anchor-client.mjs';

const uniq = String(Date.now()).slice(-7);
const phone = '0801' + uniq;
const bvn = '222' + String(Date.now()).slice(-8); // unique 11-digit BVN per run
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. customer
const customer = await anchor.createCustomer({
  fullName: { firstName: 'OpenShop', lastName: 'Test' },
  address: { addressLine_1: '1 Test Street', city: 'Lagos', state: 'Lagos', postalCode: '100001', country: 'NG' },
  email: `openshop-${uniq}@example.com`,
  phoneNumber: phone,
});
const cid = customer.data.id;
console.log('1. customer:', cid);

// 2. KYC (TIER_2, billed)
await anchor.verifyCustomer(cid, { bvn, dateOfBirth: '1990-01-01', gender: 'Male' });
console.log('2. KYC initiated');

// 3. poll verification status (sandbox may approve async)
let status = 'pending';
for (let i = 0; i < 6; i++) {
  await sleep(2000);
  const c = await anchor.getCustomer(cid);
  status = c?.data?.attributes?.verification?.status ?? 'unverified';
  console.log(`   poll ${i + 1}: status = ${status}`);
  if (status === 'approved') break;
}

// 4. open the deposit account (NUBAN)
if (status === 'approved') {
  const account = await anchor.createDepositAccount(cid);
  console.log('4. account:', account.data.id);
  // NUBAN is generated async — poll briefly.
  let nuban;
  for (let i = 0; i < 5; i++) {
    await sleep(1500);
    const num = await anchor.getAccountNumber(account.data.id);
    nuban = num?.data?.[0]?.attributes?.accountNumber;
    console.log(`   account-number poll ${i + 1}:`, nuban ?? '(pending)');
    if (nuban) break;
  }
  const bal = await anchor.getBalance(account.data.id);
  console.log('   balance (kobo):', bal?.data?.availableBalance);
} else {
  console.log('4. SKIPPED — KYC not approved yet (verdict arrives via webhook; needs a registered webhook URL).');
}
