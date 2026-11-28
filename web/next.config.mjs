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
    return config;
  },
};

export default nextConfig;
