"use client";

import type { CSSProperties, ReactNode } from "react";

import { AppPanel } from "./app-panel";

export interface ProgressPanelProps {
  label: string;
  progress?: number;
  detail?: ReactNode;
  onCancel?: () => void;
  cancelLabel?: string;
}

function clamp(value: number) {
  return Math.min(1, Math.max(0, value));
}

export function ProgressPanel({ label, progress, detail, onCancel, cancelLabel = "Cancel operation" }: ProgressPanelProps) {
  // Unknown/non-finite progress stays indeterminate; never invent elapsed progress.
  const fraction = progress === undefined || !Number.isFinite(progress) ? undefined : clamp(progress);
  const percentage = fraction === undefined ? undefined : Math.round(fraction * 100);
  const blocks = 28;
  const filledBlocks = fraction === undefined ? 0 : Math.floor(fraction * blocks);
  const characters = Math.max(1, Math.min(Array.from(label).length, 60));
  const typingStyle = {
    "--typing-steps": characters,
    "--typing-duration": `${Math.min(700, characters * 22)}ms`,
  } as CSSProperties;

  return (
    <AppPanel className="progress-panel">
      <div className="progress-panel__header">
        {onCancel ? (
          <button
            className="text-button progress-panel__cancel"
            type="button"
            onClick={onCancel}
            aria-label={cancelLabel}
          >
            <span aria-hidden="true">[</span>{cancelLabel}<span aria-hidden="true">]</span>
          </button>
        ) : null}
      </div>
      <div className="progress-panel__command">
        <span className="progress-panel__prompt" aria-hidden="true" dir="ltr">&gt;</span>
        <span className="terminal-type-line" key={label} style={typingStyle} aria-hidden="true">
          <span className="terminal-typing" aria-hidden="true">{label}</span>
          <span className="terminal-cursor" aria-hidden="true" />
        </span>
      </div>
      {/* Announce each full stage once, never each animated character/byte update. */}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{label}</span>
      <div
        className={`progress-panel__meter${fraction === undefined ? " is-indeterminate" : ""}`}
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percentage}
        dir="ltr"
      >
        <span className="progress-panel__bracket" aria-hidden="true">[</span>
        <span className="progress-panel__blocks" aria-hidden="true">
          {Array.from({ length: blocks }, (_, index) => (
            <span
              key={index}
              className={index < filledBlocks ? "is-filled"
                : fraction !== undefined && fraction < 1 && index === filledBlocks ? "is-current" : undefined}
              style={{ "--block-delay": `${index * 45}ms` } as CSSProperties}
            />
          ))}
        </span>
        <span className="progress-panel__bracket" aria-hidden="true">]</span>
        <span className="progress-panel__percent" aria-hidden="true">
          {percentage === undefined ? <span className="terminal-activity">···</span> : `${percentage}%`}
        </span>
      </div>
      {detail ? <div className="progress-panel__detail">{detail}</div> : null}
    </AppPanel>
  );
}
