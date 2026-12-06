# Contributing to OpenShop

Thanks for your interest. OpenShop is open source under the [MIT License](LICENSE).
This project handles real money on-chain, so the bar for correctness is high and the
review process is deliberately conservative.

## Ground rules

1. **Money is integer kobo — never floats.** All amounts are `uint256`/`int256` in kobo
   (₦1 = 100 kobo). Do not introduce decimal arithmetic into settlement paths.
2. **Never claim "paid" before the on-chain/settlement event.** UI state must reflect the
   chain, not intent. No optimistic "paid" labels.
3. **L0 stays untouched.** Seaport, Gnosis CTF, UMA OOv3, ERC-4337 EntryPoint, EAS are
   called through narrow interfaces in `src/interfaces/` — never copy, fork or redeploy them.
4. **Respect the layers.** L2 code holds no funds; only L3 custody contracts hold kobo
   balances. See the layer map in `layers/README.md` and the security model in the README.
5. **Contracts are not production-ready while unaudited.** Do not describe money-handling
   code as "production-ready" in docs or PRs unless the audit gate has cleared.

## Before you open a PR

Run everything that applies to your change:

```sh
# Solidity
forge build
forge test

# Web
cd web && npm install && npm run typecheck && npm run build

# Off-chain services
cd services && node indexer/projection.test.mjs
cd services && node rail/adapters.test.mjs
cd services && node auth/auth.test.mjs
```

A PR should state:

- **What changed and why** (link the issue or build-plan section, e.g. `§4.7`).
- **How it was verified** (commands run + results).
- **Risk surface** — does it touch custody, money flow, roles, or the fiat bridge?

## Style

- Solidity: match the existing style; custom errors over string reverts; events for every
  state transition that a projection/indexer needs.
- Web: use the design-system tokens/typography already in `web/`; icons are
  `@phosphor-icons/react` only; **no emoji** in UI copy.
- Keep dependencies minimal. Do not add npm packages without a clear need; pin exact
  versions where the repo already pins them.

## Security disclosure

**Do not open a public issue for a security vulnerability.** Email the maintainers
privately (see the repository profile) with reproduction steps. We will coordinate a fix
and disclosure timeline before any public details.

## Scope of contribution

Contributions are welcome across contracts, the web client, off-chain services (indexer,
auth, fiat rails), and docs. Areas explicitly gated on external sign-off (audits, Nigerian
counsel, licensed PSPs, OAuth client IDs, Anchor IP allowlist) are marked in the README —
please do not assume they can be "fixed" in code.
