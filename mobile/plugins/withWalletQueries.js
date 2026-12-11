// Android needs to *declare* which app schemes it may query before
// `Linking.canOpenURL` will tell the truth (Android 11+ package visibility).
// Without this, the MetaMask / Trust deep links silently fail and we fall
// back to the browser universal link.
//
// iOS does not need it — that side is handled by LSApplicationQueriesSchemes
// in app.json.

const { withAndroidManifest } = require("expo/config-plugins");

const PACKAGES = ["io.metamask", "com.wallet.crypto.trustapp"];

module.exports = function withWalletQueries(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;

    manifest.queries = manifest.queries || [];
    if (manifest.queries.length === 0) manifest.queries.push({});
    const queries = manifest.queries[0];

    queries.package = queries.package || [];
    for (const name of PACKAGES) {
      const exists = queries.package.some(
        (p) => p.$ && p.$["android:name"] === name,
      );
      if (!exists) queries.package.push({ $: { "android:name": name } });
    }

    // Some Android builds of these wallets only register a scheme, not a package.
    queries.intent = queries.intent || [];
    for (const scheme of ["metamask", "trust"]) {
      const exists = queries.intent.some((i) =>
        (i.data || []).some((d) => d.$ && d.$["android:scheme"] === scheme),
      );
      if (!exists) {
        queries.intent.push({
          action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
          data: [{ $: { "android:scheme": scheme } }],
        });
      }
    }

    return config;
  });
};
