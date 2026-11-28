import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OpenShop",
    short_name: "OpenShop",
    description: "Programmable multi-milestone escrow on Base",
    start_url: "/",
    display: "standalone",
    background_color: "#F6F7F9",
    theme_color: "#2450C8",
  };
}
