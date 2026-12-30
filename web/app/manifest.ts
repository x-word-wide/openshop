import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BuyChat",
    short_name: "BuyChat",
    description: "Buy and sell with escrow on Base. Built by OpenShop.",
    start_url: "/",
    display: "standalone",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
    background_color: "#FAF7F2",
    theme_color: "#B04A2F",
  };
}
