// OpenShop KE_XXX rail adapter — Kenya (build plan §4.8). Provider-agnostic SCAFFOLD.
//
// ⚠️ NO licensed Kenyan PSP is wired in yet. There is deliberately no concrete HTTP
// client here: the real provider (a licensed Kenyan payment service provider — e.g. an
// M-Pesa API aggregator / licensed PSP that can hold segregated shillings and issue
// virtual wallets) must be integrated through `createKeRail({ client })` once licensed
// and its API is reviewed. Until then every method fails fast with
// `PROVIDER_NOT_CONFIGURED` so nothing can silently no-op.
//
// Money discipline: KES is handled in INTEGER cents (1 shilling = 100 cents) — the
// same integer-only, never-float rule as NGN kobo and GHS pesewas.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const RAIL_ID = 'KE_XXX';
const COUNTRY_CODE = 'KE';
const ASSET = 'KES';
const MINOR_UNIT = 'cents'; // 100 cents = 1 KES; all amounts integer cents

/// Env resolution — mirrors `services/config.mjs` / `anchor-client.mjs`: process.env
/// first, then a repo-root `.env` fallback via readFileSync.
function envVar(name) {
  if (process.env[name]) return process.env[name];
  try {
    const text = readFileSync(join(__dirname, '..', '..', '.env'), 'utf8');
    const m = text.match(new RegExp(`^${name}=(.+)$`, 'm'));
    return m ? m[1].trim() : undefined;
  } catch {
    return undefined;
  }
}

/// Credentials expected once a licensed Kenyan PSP is wired in. Names are stable
/// placeholders — the concrete keys (and any extra auth material) are set by whoever
/// integrates the real provider.
function providerConfig() {
  return {
    apiKey: envVar('KE_RAIL_API_KEY'),
    baseUrl: envVar('KE_RAIL_BASE_URL'),
    webhookSecret: envVar('KE_RAIL_WEBHOOK_SECRET'),
  };
}

/// Stable error prefix. Callers/tests match on `PROVIDER_NOT_CONFIGURED`.
function notConfigured() {
  return new Error(
    'PROVIDER_NOT_CONFIGURED: KE_XXX has no licensed Kenyan PSP wired in. ' +
      'Set KE_RAIL_API_KEY (and KE_RAIL_BASE_URL / KE_RAIL_WEBHOOK_SECRET), then inject ' +
      'the licensed provider client via createKeRail({ client }).',
  );
}

/// Build a `KE_XXX` RailAdapter.
///
/// `deps.client` is the injectable, replaceable concrete HTTP client (the licensed
/// PSP's API wrapper — e.g. an M-Pesa aggregator). It must expose the same method names
/// as the adapter below: `createWallet`, `getBalance`, `confirmInbound`,
/// `initiatePayout`, `signFundsHeld`, `verifyWebhook`, `feesAndCaps`. `deps.config`
/// overrides the env-derived credentials.
///
/// Until a licensed provider is integrated, `client` is undefined and every method
/// throws `PROVIDER_NOT_CONFIGURED` — credentials alone are not enough to make the
/// scaffold live; a real, reviewed provider client must also be injected.
export function createKeRail(deps = {}) {
  const config = deps.config ?? providerConfig();
  const client = deps.client;

  function requireProvider() {
    if (!config.apiKey) {
      throw new Error(
        'PROVIDER_NOT_CONFIGURED: KE_RAIL_API_KEY not set (no licensed Kenyan PSP configured for KE_XXX).',
      );
    }
    if (!client) {
      throw new Error(
        'PROVIDER_NOT_CONFIGURED: no concrete client wired for KE_XXX (inject via createKeRail({ client })).',
      );
    }
  }

  return {
    railId: RAIL_ID,
    countryCode: COUNTRY_CODE,
    supportedAssets: [ASSET],
    minorUnit: MINOR_UNIT,

    /// Provision a Kenyan wallet (virtual account / till) on KYC verification.
    createWallet: async (userId, kycRef) => {
      requireProvider();
      return client.createWallet(userId, kycRef);
    },

    /// Integer-cents balance of a wallet.
    getBalance: async (walletRef) => {
      requireProvider();
      return client.getBalance(walletRef);
    },

    /// Re-query an inbound credit (never trust the webhook body alone, §4.5).
    confirmInbound: async (reference) => {
      requireProvider();
      return client.confirmInbound(reference);
    },

    /// Payout to a bank/M-Pesa reference; integer cents only.
    initiatePayout: async (walletRef, amount, bankRef) => {
      requireProvider();
      return client.initiatePayout(walletRef, amount, bankRef);
    },

    /// EIP-712 `FundsHeld` attestation after re-queried confirmation of cleared funds.
    signFundsHeld: async (agreementId, amount, vaultRef) => {
      requireProvider();
      return client.signFundsHeld(agreementId, amount, vaultRef);
    },

    /// Webhook verification is provider-specific. The licensed PSP's scheme (HMAC
    /// algorithm, header name, base64/hex encoding) is implemented in the injected
    /// client using a timing-safe compare — mirroring Anchor's HMAC-SHA1 and
    /// Paystack's HMAC-SHA512. The scaffold only delegates.
    verifyWebhook: (raw, sig) => {
      requireProvider();
      return client.verifyWebhook(raw, sig);
    },

    /// Fee schedule + caps come from the licensed PSP's terms + ProtocolConfig.
    feesAndCaps: () => {
      requireProvider();
      return client.feesAndCaps();
    },
  };
}

/// Default instance — env-only, no injected client. Every method throws
/// `PROVIDER_NOT_CONFIGURED` until a licensed Kenyan PSP is wired in.
export const keRail = createKeRail();

export default keRail;
