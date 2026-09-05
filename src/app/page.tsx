import type { Metadata } from "next";

import { AppShell } from "@/components/shell/app-shell";
import { IntroScreen } from "@/features/intro/intro-screen";

export const metadata: Metadata = {
  title: "How to use PolyZip",
  description: "Learn how to create, send, open, and extract a private PolyZip vault.",
};

export default function HomePage() {
  return <AppShell><IntroScreen /></AppShell>;
}
