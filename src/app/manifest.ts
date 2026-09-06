import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PolyZip",
    short_name: "PolyZip",
    description: "Hide encrypted files inside everyday media. Nothing is uploaded.",
    start_url: "/",
    display: "standalone",
    background_color: "#04090d",
    theme_color: "#6ed9eb",
    icons: [
      {
        src: "/brand/polyzip-logo-nightwire.png",
        sizes: "256x256",
        type: "image/png",
      },
    ],
  };
}
