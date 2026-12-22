import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BuyChat",
    short_name: "BuyChat",
    description: "Programmable multi-milestone escrow on Base — by OpenShop",
    start_url: "/",
    display: "standalone",
    background_color: "#FAF7F2",
    theme_color: "#B04A2F",
  };
}
