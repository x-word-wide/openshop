import { scan, query } from './indexer.mjs';
import { targets } from './surfaces.mjs';

const watched = targets().map((t) => t.name);
console.log(`watching ${watched.length} surfaces: ${watched.join(', ') || '(none — set env addresses or CHAIN=sepolia)'}`);

const events = await scan(0n);
console.log(`\nindexed ${events.length} events:`);
for (const e of events) {
  console.log(`  [${e.surface}] ${e.event}`, JSON.stringify(e.args).slice(0, 90));
}

console.log('\nper-surface event counts:');
for (const name of watched) {
  const n = (await query({ surface: name })).length;
  console.log(`  ${name}: ${n}`);
}

const funded = await query({ surface: 'escrow', event: 'Funded' });
console.log(`\nescrow funded events: ${funded.length}`);
