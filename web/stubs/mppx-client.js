// Stub for viem Tempo Gateway's optional `mppx/client` peer dependency.
// The Gateway decorator dynamically imports it only when paying through the
// Tempo Gateway — a path this app never uses on Base. Aliased in
// next.config.mjs (same pattern as the @x402/* stubs) so builds stay clean.
export const Mppx = undefined;
export const tempo = undefined;
export default {};
