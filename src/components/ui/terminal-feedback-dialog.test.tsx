// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode, useRef, useState } from "react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TerminalFeedbackDialog } from "./terminal-feedback-dialog";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
  vi.useRealTimers();
});

describe("terminal feedback popup", () => {
  it.each(["processing", "error", "success", "info"] as const)("shows concise operation output without decorative terminal slogans for %s", (state) => {
    render(<TerminalFeedbackDialog open locale="en" operation="create" state={state} label="Operation output" onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector(".terminal-window-title")).toHaveTextContent("polyzip / create");
    expect(dialog).not.toHaveTextContent(/terminal|stdout|local-session|INIT|LINK|SYNC|workspace|simulated/i);
    expect(dialog.querySelector(".modal__close")).toHaveTextContent("[x]");
    if (state === "processing") {
      expect(dialog.querySelector(".progress-panel__prompt")).toHaveTextContent(">");
      expect(dialog.querySelector("ol")).toBeNull();
    } else {
      expect(dialog.querySelector(".terminal-dialog__message")).toHaveTextContent("Operation output");
    }
  });

  it("portals processing outside the workspace and its busy ancestor", () => {
    const { container } = render(
      <main aria-busy="true"><TerminalFeedbackDialog open locale="en" state="processing" label="Reading files" progress={.25} onClose={vi.fn()} onCancel={vi.fn()} /></main>,
    );
    const dialog = screen.getByRole("dialog", { name: "Processing" });
    expect(container).not.toContainElement(dialog);
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(dialog.closest('[aria-busy="true"]')).toBeNull();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveFocus();
    expect(within(dialog).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    expect(dialog.querySelector(".terminal-typing")).toHaveTextContent("Reading files");
    expect(screen.getByRole("main").querySelector(".progress-panel")).toBeNull();
  });

  it("provides separate close/cancel controls and does not cancel on an accidental backdrop click", () => {
    const close = vi.fn();
    const cancel = vi.fn();
    render(<TerminalFeedbackDialog open locale="en" state="processing" label="Compressing files" onClose={close} onCancel={cancel} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.mouseDown(dialog.parentElement!);
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Close and cancel operation" }));
    expect(close).toHaveBeenCalledOnce();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("keeps the popup and typing node stable for byte updates, then repairs focus on completion", () => {
    const onClose = vi.fn();
    const { rerender } = render(<TerminalFeedbackDialog open locale="en" state="processing" label="Reading files" progress={.1} onClose={onClose} onCancel={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    const typing = dialog.querySelector(".terminal-typing");
    const cancel = screen.getByRole("button", { name: "Cancel" });
    cancel.focus();
    rerender(<TerminalFeedbackDialog open locale="en" state="processing" label="Reading files" progress={.8} onClose={onClose} onCancel={vi.fn()} />);
    expect(screen.getByRole("dialog")).toBe(dialog);
    expect(dialog.querySelector(".terminal-typing")).toBe(typing);
    expect(cancel).toHaveFocus();
    rerender(<TerminalFeedbackDialog open locale="en" state="success" label="Vault ready" onClose={onClose} />);
    expect(screen.getByRole("dialog", { name: "Complete" })).toBe(dialog);
    expect(dialog).toHaveFocus();
    expect(within(dialog).getByRole("status")).toHaveTextContent("Vault ready");
    expect(dialog.querySelector(".terminal-typing")).toBeNull();
  });

  it("shows complete errors immediately with localized close controls", () => {
    render(<TerminalFeedbackDialog open locale="ar" state="error" label="تعذر فتح الأرشيف" onClose={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "فشلت العملية" });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("تعذر فتح الأرشيف");
    expect(within(dialog).getByRole("button", { name: "إغلاق" })).toHaveTextContent("[x]");
    expect(within(dialog).getByRole("alert").querySelector("p")).toHaveAttribute("dir", "auto");
    expect(dialog.querySelector(".terminal-typing")).toBeNull();
  });

  it("traps keyboard focus and restores a stable trigger when closed", () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      const trigger = useRef<HTMLButtonElement>(null);
      return <><button ref={trigger} onClick={() => setOpen(true)}>Run</button>
        <TerminalFeedbackDialog open={open} locale="en" state="processing" label="Reading" returnFocusRef={trigger} onClose={() => setOpen(false)} onCancel={() => setOpen(false)} />
      </>;
    }
    render(<StrictMode><Harness /></StrictMode>);
    const trigger = screen.getByRole("button", { name: "Run" });
    trigger.focus();
    fireEvent.click(trigger);
    const close = screen.getByRole("button", { name: "Close and cancel operation" });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    for (const target of [close, cancel, close]) {
      fireEvent.keyDown(document, { key: "Tab" });
      expect(target).toHaveFocus();
    }
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveFocus();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("");
  });

  it("hydrates an initially open dialog without rendering a server portal or missing focus setup", async () => {
    const content = <TerminalFeedbackDialog open locale="en" state="info" label="Ready" onClose={vi.fn()} />;
    expect(renderToString(content)).toBe("");
    const host = document.createElement("div");
    document.body.append(host);
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(async () => { root = hydrateRoot(host, content); });
      expect(screen.getByRole("dialog", { name: "Notice" })).toHaveFocus();
      expect(document.body.style.overflow).toBe("hidden");
    } finally {
      await act(async () => root?.unmount());
      host.remove();
    }
    expect(document.body.style.overflow).toBe("");
  });

  it("creates no synthetic log timers and leaves no scroll lock on unmount", () => {
    vi.useFakeTimers();
    document.body.style.overflow = "scroll";
    const { unmount } = render(<StrictMode><TerminalFeedbackDialog open locale="en" state="processing" label="Reading" onClose={vi.fn()} /></StrictMode>);
    // jsdom focus() schedules a zero-delay selectionchange event. Flush that
    // native event before checking for application animation timers.
    act(() => { vi.advanceTimersByTime(0); });
    expect(vi.getTimerCount()).toBe(0);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(document.body.style.overflow).toBe("scroll");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps long-running progress real and distinguishes the cosmetic completion hold", () => {
    vi.useFakeTimers();
    const { rerender } = render(<TerminalFeedbackDialog open locale="en" state="processing" label="Compressing files" progress={.2} onClose={vi.fn()} />);
    act(() => { vi.advanceTimersByTime(6_000); });
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "20");
    expect(screen.getByRole("status")).toHaveTextContent("Compressing files");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    rerender(<TerminalFeedbackDialog open locale="en" state="processing" label="Compressing files" finishing progress={.2} detail="0 B / 100 B" onClose={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    expect(screen.getByRole("status")).toHaveTextContent("Finalizing output");
    expect(screen.getByRole("button", { name: "Close and discard result" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard result" })).toBeInTheDocument();
    expect(screen.queryByText("0 B / 100 B")).not.toBeInTheDocument();
    expect(screen.queryByText(/terminal display|finishing terminal sequence/)).not.toBeInTheDocument();
  });

  it("never schedules generated output on errors, completion, reopening, or closing", () => {
    vi.useFakeTimers();
    const { rerender } = render(<TerminalFeedbackDialog open locale="en" state="processing" label="Reading" onClose={vi.fn()} />);
    act(() => { vi.advanceTimersByTime(1_000); });
    expect(vi.getTimerCount()).toBe(0);
    rerender(<TerminalFeedbackDialog open locale="en" state="error" label="Read failed" onClose={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Read failed");
    expect(vi.getTimerCount()).toBe(0);
    rerender(<TerminalFeedbackDialog open locale="en" state="processing" label="Reading" onClose={vi.fn()} />);
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    rerender(<TerminalFeedbackDialog open locale="en" state="success" label="Ready" onClose={vi.fn()} />);
    expect(vi.getTimerCount()).toBe(0);
    rerender(<TerminalFeedbackDialog open locale="en" state="processing" label="Reading" onClose={vi.fn()} />);
    rerender(<TerminalFeedbackDialog open={false} locale="en" state="processing" label="Reading" onClose={vi.fn()} />);
    act(() => { vi.advanceTimersByTime(0); });
    expect(vi.getTimerCount()).toBe(0);
  });
});
