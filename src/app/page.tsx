import type { Metadata } from "next";

import { AppShell } from "@/components/shell/app-shell";
import { IntroScreen } from "@/features/intro/intro-screen";

export const metadata: Metadata = {
  title: "Hide files locally",
  description: "Pick a cover, lock your files, and open them later without uploading anything.",
};

export default function HomePage() {
  return <AppShell><IntroScreen /></AppShell>;
}
