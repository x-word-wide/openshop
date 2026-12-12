import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OpenShop",
    short_name: "OpenShop",
    description: "Programmable multi-milestone escrow on Base",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF7F2",
    theme_color: "#B04A2F",
  };
}
