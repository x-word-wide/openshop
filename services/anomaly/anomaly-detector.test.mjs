// Test-only: anomaly detector (self-vouch loops + related-account clusters). No I/O.
import assert from 'node:assert';
import { findSelfVouchLoops, jailedAccounts } from './anomaly-detector.mjs';

// 1. direct self-vouch (A vouches for A)
assert.deepStrictEqual(findSelfVouchLoops({ A: ['A'] }), ['A']);

// 2. mutual self-vouch (A↔B loop)
assert.deepStrictEqual(findSelfVouchLoops({ A: ['B'], B: ['A'] }), ['A', 'B']);

// 3. longer cycle (A→B→C→A)
assert.deepStrictEqual(findSelfVouchLoops({ A: ['B'], B: ['C'], C: ['A'] }), ['A', 'B', 'C']);

// 4. no loop (A vouches for B, B vouches for C — acyclic)
assert.deepStrictEqual(findSelfVouchLoops({ A: ['B'], B: ['C'] }), []);

// 5. related-account clusters: [A,B], [B,C] -> one cluster {A,B,C}
const clusters = jailedAccounts([['A', 'B'], ['B', 'C'], ['D', 'E']], 3);
assert.deepStrictEqual(clusters, [['A', 'B', 'C']]); // {D,E} is size 2 < 3, not jailed

// 6. all clusters below threshold -> empty jail
assert.deepStrictEqual(jailedAccounts([['A', 'B'], ['C', 'D']], 3), []);

console.log('anomaly detector: OK (self-vouch loops + related-account clusters + jail threshold)');
