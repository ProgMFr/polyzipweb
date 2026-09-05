// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appendOperationProgress } from "@/lib/operation-log";
import { TerminalProcessLog } from "./terminal-process-log";

afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("real processing transcript", () => {
  it("renders nothing until actual events arrive, even after five seconds", () => {
    vi.useFakeTimers();
    const { container } = render(<TerminalProcessLog locale="en" entries={[]} />);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(container).toBeEmptyDOMElement();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shows only received stages with their real timestamps, byte counts, and outcomes", () => {
    let entries = appendOperationProgress([], { stage: "reading", phase: "completed", processedBytes: 1024, totalBytes: 1024 }, 23);
    entries = appendOperationProgress(entries, { stage: "deriving-key", phase: "started", processedBytes: 0, totalBytes: 0 }, 34);
    const { container } = render(<TerminalProcessLog locale="en" entries={entries} />);
    expect(screen.getByRole("list", { name: "Operation steps" })).toBeInTheDocument();
    expect(screen.getByText("0.023s")).toBeInTheDocument();
    expect(screen.getByText("1 KiB")).toBeInTheDocument();
    expect(screen.getByText("Reading files")).toBeInTheDocument();
    expect(screen.getByText("Deriving encryption keys")).toBeInTheDocument();
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector('li[data-status="done"]')).toHaveTextContent("[ok]");
    expect(screen.queryByText("Encrypting data")).not.toBeInTheDocument();
  });

  it("updates a running row without duplicating it or restarting a typing loop", () => {
    let entries = appendOperationProgress([], { stage: "reading", processedBytes: 0, totalBytes: 10 }, 0);
    const { container, rerender } = render(<TerminalProcessLog locale="en" entries={entries} />);
    const line = container.querySelector("li");
    entries = appendOperationProgress(entries, { stage: "reading", processedBytes: 10, totalBytes: 10 }, 45);
    rerender(<TerminalProcessLog locale="en" entries={entries} />);
    expect(container.querySelector("li")).toBe(line);
    expect(line).toHaveAttribute("data-status", "done");
    expect(container.querySelectorAll("li")).toHaveLength(1);
  });

  it("retains completed output during the five-second hold without generating extra steps", () => {
    vi.useFakeTimers();
    const entries = appendOperationProgress([], { stage: "assembling", phase: "completed", processedBytes: 256, totalBytes: 256 }, 80);
    const { container } = render(<TerminalProcessLog locale="en" entries={entries} />);
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(container.querySelectorAll("li")).toHaveLength(1);
    expect(screen.getByText("0.080s")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("exposes readable historical steps without repeated live announcements", () => {
    const entries = appendOperationProgress([], { stage: "signing", phase: "completed", processedBytes: 16, totalBytes: 16 }, 20);
    const { container } = render(<TerminalProcessLog locale="en" entries={entries} />);
    expect(screen.getByRole("list")).not.toHaveAttribute("aria-hidden");
    expect(container.querySelector('[aria-live], [role="status"], [role="log"]')).toBeNull();
  });

  it("localizes steps and statuses without reversing timestamps", () => {
    const entries = appendOperationProgress([], { stage: "deriving-key", phase: "completed", processedBytes: 0, totalBytes: 0 }, 25);
    render(<div dir="rtl"><TerminalProcessLog locale="ar" entries={entries} /></div>);
    expect(screen.getByText("اشتقاق مفاتيح التشفير")).toBeInTheDocument();
    expect(screen.getByText("[تم]")).toBeInTheDocument();
    expect(screen.getByText("0.025s")).toHaveAttribute("dir", "ltr");
  });

  it("creates no interval, timeout, or idle loop through StrictMode", () => {
    vi.useFakeTimers();
    const entries = appendOperationProgress([], { stage: "reading", processedBytes: 0, totalBytes: 10 }, 0);
    const { unmount } = render(<StrictMode><TerminalProcessLog locale="en" entries={entries} /></StrictMode>);
    expect(vi.getTimerCount()).toBe(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
