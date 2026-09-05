"use client";

import type { ReactNode } from "react";
import { useWorkspace } from "@/context/workspace-context";
import { TerminalStatusProvider } from "@/context/terminal-status-context";

import { TerminalHeader } from "./terminal-header";
import { TerminalStatusBar } from "./terminal-status-bar";
import { CircuitBackground } from "./circuit-background";
import { MobileNavigation } from "./mobile-navigation";

export interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { locale, reduceMotion } = useWorkspace();
  const isArabic = locale === "ar";

  return (
    <TerminalStatusProvider>
      <div
        className="app-shell"
        dir={isArabic ? "rtl" : "ltr"}
        data-reduce-motion={reduceMotion ? "true" : "false"}
      >
        <CircuitBackground reduceMotion={reduceMotion} />
        <a className="skip-link" href="#workspace-content">
          {isArabic ? "انتقل إلى المحتوى" : "Skip to content"}
        </a>
        <TerminalHeader />
        <div className="workspace-content" id="workspace-content" tabIndex={-1}>
          {children}
        </div>
        <TerminalStatusBar />
        <MobileNavigation />
      </div>
    </TerminalStatusProvider>
  );
}

export default AppShell;
