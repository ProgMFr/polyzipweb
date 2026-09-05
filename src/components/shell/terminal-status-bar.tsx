"use client";

import { useTerminalStatusValue } from "@/context/terminal-status-context";
import { useWorkspace } from "@/context/workspace-context";
import { formatBytes } from "@/lib/formatters";

export function TerminalStatusBar() {
  const { locale } = useWorkspace();
  const { state, fileCount, totalBytes, detail } = useTerminalStatusValue();
  const arabic = locale === "ar";
  const labels = arabic
    ? { ready: "جاهز", working: "جارٍ العمل", error: "تحتاج انتباهاً", success: "اكتمل" }
    : { ready: "READY", working: "WORKING", error: "ATTENTION", success: "DONE" };

  return (
    <footer className="terminal-statusbar">
      <div className="terminal-statusbar__summary">
        <span className="terminal-state" data-state={state} role="status">{labels[state]}</span>
        <span className="terminal-local">{arabic ? "محلي فقط" : "LOCAL ONLY"}</span>
        {fileCount !== undefined ? (
          <span className="terminal-statusbar__detail">
            {fileCount} {arabic ? "ملفات" : "files"}
            {totalBytes !== undefined ? <> · <bdi dir="ltr">{formatBytes(totalBytes)}</bdi></> : null}
          </span>
        ) : detail ? <span className="terminal-statusbar__detail">{detail}</span> : null}
      </div>
      <div className="terminal-key-help" aria-label={arabic ? "إرشادات لوحة المفاتيح" : "Keyboard help"}>
        <span><kbd>Tab</kbd>: {arabic ? "التالي" : "next control"}</span>
        <span><kbd>Space</kbd>: {arabic ? "تبديل" : "toggle"}</span>
        <span><kbd>Enter</kbd>: {arabic ? "تفعيل" : "activate"}</span>
      </div>
    </footer>
  );
}
