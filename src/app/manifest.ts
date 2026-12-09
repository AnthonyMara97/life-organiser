import type { MetadataRoute } from "next";

// The installable web app manifest. Hand-written rather than generated: the
// values are the app's own — name, scope, start URL — not anything a generator
// would discover. `start_url` is `/dashboard` (the `/` route only redirects),
// and `display: "standalone"` is what makes it open without browser chrome.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Life Organiser",
    short_name: "Life",
    description: "A private household organiser.",
    id: "/",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#fafafa",
    theme_color: "#fafafa",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
