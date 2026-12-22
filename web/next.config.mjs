import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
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
    config.plugins.push(new wp.DefinePlugin({ "typeof indexedDB": '"undefined"', "typeof localStorage": '"undefined"' })); 

    // pino's optional pretty printer is only used in dev tooling; stub it like x402 above. 
    config.resolve.alias["@walletconnect/logger"] = false; // walletconnect logger → pino chain pulls pino-pretty (optional peer) 
    return config;
  },
};

export default nextConfig;
