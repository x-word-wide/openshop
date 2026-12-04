// OpenShop anomaly detection (build plan §4.6 self-vouch loops, §4.10 jail/cluster) —
// graph-based, ported from BuyChat's anomaly-detector logic. Pure, off-chain, no I/O.
//
// Two detectors:
//  - `findSelfVouchLoops(vouches)`   — accounts that (transitively) vouch for themselves.
//  - `jailedAccounts(links, min)`    — related-account clusters (union-find over shared
//                                      phone/device/IP links) of size ≥ `min` — the Sybil
//                                      jail that blocks related accounts from the same
//                                      circle/deal.

/// Detect accounts in a self-vouch cycle (a vouch graph edge u→v means "u vouches for v").
export function findSelfVouchLoops(vouches) {
  const looped = new Set();
  const WHITE = 0, GREY = 1, BLACK = 2;
  const color = new Map();
  const stack = [];

  function dfs(node) {
    color.set(node, GREY);
    stack.push(node);
    for (const next of vouches[node] ?? []) {
      const c = color.get(next);
      if (c === GREY) {
        const start = stack.indexOf(next);
        for (let i = start; i < stack.length; i++) looped.add(stack[i]);
      } else if (c === undefined || c === WHITE) {
        dfs(next);
      }
    }
    stack.pop();
    color.set(node, BLACK);
  }

  for (const node of Object.keys(vouches)) {
    if (!color.has(node)) dfs(node);
  }
  return [...looped].sort();
}

/// Union-find over `links` (array of [a, b] pairs of related accounts).
function relatedClusters(links) {
  const parent = new Map();
  const find = (x) => {
    if (!parent.has(x)) parent.set(x, x);
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x))); // path compression
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };

  for (const [a, b] of links) union(a, b);

  const groups = new Map();
  for (const node of parent.keys()) {
    const root = find(node);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(node);
  }
  return [...groups.values()].map((g) => g.sort());
}

/// Clusters of size ≥ `min` — the jail list. Returns arrays of related account ids.
export function jailedAccounts(links, min) {
  return relatedClusters(links).filter((cluster) => cluster.length >= min);
}

export default { findSelfVouchLoops, jailedAccounts };
