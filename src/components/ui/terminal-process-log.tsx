"use client";

import { useEffect, useRef } from "react";
import type { Locale } from "@/lib/i18n";
import { formatBytes } from "@/lib/formatters";
import { operationStageLabel, type OperationLogEntry } from "@/lib/operation-log";

interface TerminalProcessLogProps {
  locale: Locale;
  entries: readonly OperationLogEntry[];
}

/** A transcript of received Worker events. Time alone never creates a row. */
export function TerminalProcessLog({ locale, entries }: TerminalProcessLogProps) {
  const list = useRef<HTMLOListElement>(null);
  const following = useRef(true);
  const lastId = entries.at(-1)?.id;
  useEffect(() => {
    if (list.current && following.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lastId]);
  if (!entries.length) return null;
  const statusLabels = locale === "ar"
    ? { done: "تم", running: "جارٍ", failed: "فشل", cancelled: "ألغي" }
    : { done: "ok", running: "…", failed: "fail", cancelled: "stop" };

  return (
    <ol
      ref={list}
      className="terminal-process-log__steps"
      aria-label={locale === "ar" ? "خطوات العملية" : "Operation steps"}
      tabIndex={0}
      onScroll={(event) => {
        const element = event.currentTarget;
        following.current = element.scrollHeight - element.clientHeight - element.scrollTop < 8;
      }}
    >
      {entries.map((entry) => (
        <li key={entry.id} data-status={entry.status}>
          <span className="terminal-process-log__stamp" dir="ltr">{(entry.startedMs / 1_000).toFixed(3)}s</span>
          <span className="terminal-process-log__text">{operationStageLabel(entry.stage, locale)}</span>
          <span className="terminal-process-log__bytes" dir="ltr">{entry.totalBytes > 0 ? formatBytes(entry.processedBytes) : ""}</span>
          <span className="terminal-process-log__result">[{statusLabels[entry.status]}]</span>
        </li>
      ))}
    </ol>
  );
}
