import type { MetadataRoute } from "next";

/** Lets the Portal be installed as an app; iPhone / iPad only allow Web Push for an installed (Home Screen) app. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "iExcellence Portal",
    short_name: "iEX Portal",
    description: "Company news, services, shortcuts and messages",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f6f3",
    theme_color: "#f26b1d",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
