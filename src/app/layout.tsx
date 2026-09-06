import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

import { WorkspaceProvider } from "@/context/workspace-context";

import "./globals.css";

const terminalFont = localFont({
  src: [
    { path: "../../public/fonts/jetbrains-mono-regular.woff2", weight: "400", style: "normal" },
    { path: "../../public/fonts/jetbrains-mono-semibold.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-terminal",
  display: "swap",
  fallback: ["SFArabic", "Consolas", "Courier New"],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: {
    default: "PolyZip",
    template: "%s · PolyZip",
  },
  description: "Hide encrypted files inside everyday media. Everything stays on your device.",
  applicationName: "PolyZip",
  icons: {
    icon: "/brand/polyzip-logo-nightwire.png",
    apple: "/brand/polyzip-logo-nightwire.png",
  },
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#04090d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="ar" dir="rtl" className={terminalFont.variable} suppressHydrationWarning>
      <body>
        <WorkspaceProvider>{children}</WorkspaceProvider>
      </body>
    </html>
  );
}
