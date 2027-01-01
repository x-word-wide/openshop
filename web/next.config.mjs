import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  compress: true,
  experimental: {
    // Tree-shake barrel imports so only the icons/animations actually used
    // reach the browser bundle.
    optimizePackageImports: ["@phosphor-icons/react", "framer-motion"],
    // Client router cache: keep prefetched / visited routes in memory so
    // back/forward and revisits render instantly instead of re-fetching RSC.
    staleTimes: { dynamic: 30, static: 300 },
  },
  webpack: (config) => {
    // RainbowKit's Coinbase connector pulls @coinbase/cdp-sdk, which optionally imports
    // the x402 payment packages we don't use. Stub them out so they don't break the build.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@x402/core": false,
      "@x402/evm": false,
    };

    // WalletConnect/idb-keyval touch indexedDB at module scope; SSR prerender has none.
    // Define `typeof` guards so they short-circuit instead of throwing during build.
    // (webpack comes from next/dist/compiled — no top-level dep needed.)
    const wp = require("next/dist/compiled/webpack/webpack-lib.js");
    config.plugins.push(new wp.DefinePlugin({ "typeof indexedIDB": '"undefined"', "typeof localStorage": '"undefined"' }));

    // pino's optional pretty printer is only used in dev tooling; stub it like x402 above.
    config.resolve.alias["@walletconnect/logger"] = false; // walletconnect logger → pino chain pulls pino-pretty (optional peer)

    // viem's optional Tempo Gateway lazily loads mppx/client on first request —
    // only used to pay via the Tempo Gateway, never on Base in this app. Alias it
    // to an empty stub (same pattern as @x402/* above) to silence the warning.
    config.resolve.alias["mppx/client"] = new URL("./stubs/mppx-client.js", import.meta.url).pathname;

    return config;
  },
};

export default nextConfig;
