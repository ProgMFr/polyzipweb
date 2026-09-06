"use client";

import type { ReactNode, RefObject } from "react";
import type { Locale } from "@/lib/i18n";
import type { OperationLogEntry } from "@/lib/operation-log";

import { Modal } from "./modal";
import { ProgressPanel } from "./progress-panel";
import { TerminalProcessLog } from "./terminal-process-log";

export type TerminalFeedbackState = "processing" | "error" | "success" | "info";

export interface TerminalFeedbackDialogProps {
  open: boolean;
  locale: Locale;
  state: TerminalFeedbackState;
  label: string;
  operation?: string;
  detail?: ReactNode;
  progress?: number;
  steps?: readonly OperationLogEntry[];
  /** Actual work succeeded; keep its completed output for the requested minimum. */
  finishing?: boolean;
  onClose: () => void;
  onCancel?: () => void;
  actions?: ReactNode;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

export function TerminalFeedbackDialog({
  open, locale, state, label, operation, detail, progress, steps = [], finishing = false,
  onClose, onCancel, actions, returnFocusRef,
}: TerminalFeedbackDialogProps) {
  const arabic = locale === "ar";
  const processing = state === "processing";
  const titles = arabic
    ? { processing: "جارٍ المعالجة", error: "فشلت العملية", success: "اكتملت العملية", info: "إشعار" }
    : { processing: "Processing", error: "Operation failed", success: "Complete", info: "Notice" };
  const closeLabel = processing
    ? finishing
      ? (arabic ? "إغلاق وتجاهل النتيجة" : "Close and discard result")
      : (arabic ? "إغلاق وإلغاء العملية" : "Close and cancel operation")
    : (arabic ? "إغلاق" : "Close");
  // The live line below already shows the current stage. Keep completed/failed
  // steps above it, and don't duplicate the engine's final completed marker.
  const transcript = steps.filter((entry) => entry.stage !== "completed" &&
    !(processing && !finishing && entry === steps.at(-1) && entry.status === "running"));

  return (
    <Modal
      open={open}
      title={<>
        <span className="terminal-window-title" aria-hidden="true" dir="ltr">polyzip{operation ? ` / ${operation}` : ""}</span>
        <span className="sr-only">{titles[state]}</span>
      </>}
      className={`terminal-dialog terminal-dialog--${state}`}
      closeLabel={closeLabel}
      closeContent={<span aria-hidden="true" dir="ltr">[x]</span>}
      onClose={onClose}
      dismissOnBackdrop={false}
      returnFocusRef={returnFocusRef}
      actions={<>
        <p className="terminal-dialog__hint"><kbd>Esc</kbd> · {processing
          ? finishing ? (arabic ? "تجاهل النتيجة" : "discard result") : (arabic ? "إلغاء" : "cancel")
          : (arabic ? "إغلاق" : "close")}</p>
        {actions}
      </>}
    >
      <div className="terminal-dialog__output">
        <TerminalProcessLog locale={locale} entries={transcript} />
        {processing ? (
          <ProgressPanel
            label={finishing ? (arabic ? "جارٍ إنهاء النتيجة" : "Finalizing output") : label}
            progress={finishing ? 1 : progress}
            detail={finishing ? undefined : detail}
            onCancel={onCancel}
            cancelLabel={finishing ? (arabic ? "تجاهل النتيجة" : "Discard result") : (arabic ? "إلغاء" : "Cancel")}
          />
        ) : (
          <>
            <div className="terminal-dialog__message" role={state === "error" ? "alert" : "status"} aria-atomic="true" tabIndex={0}>
              <span className="terminal-dialog__marker" aria-hidden="true" dir="ltr">[{state === "error" ? "error" : state === "success" ? "done" : "info"}]</span>
              <p dir="auto">{label}</p>
            </div>
            {detail ? <div className="terminal-dialog__detail">{detail}</div> : null}
          </>
        )}
      </div>
    </Modal>
  );
}
