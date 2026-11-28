import { scan, query } from './indexer.mjs';

const events = await scan(0n);
console.log(`indexed ${events.length} events (escrow + foodbarn):`);
for (const e of events) {
  console.log(`  [${e.surface}] ${e.event}`, JSON.stringify(e.args).slice(0, 100));
}

const created = query({ surface: 'escrow', event: 'Created' });
console.log(`\nagreements created: ${created.length}`);
const funded = query({ surface: 'escrow', event: 'Funded' });
console.log(`escrow funded events: ${funded.length}`);
