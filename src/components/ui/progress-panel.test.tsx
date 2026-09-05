// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ProgressPanel } from "./progress-panel";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("terminal processing output", () => {
  it("shows real stage progress as blocks, with one complete accessible announcement", () => {
    const { container } = render(<ProgressPanel label="Reading files" progress={.25} detail="24 KiB / 96 KiB" />);
    expect(screen.getByRole("progressbar", { name: "Reading files" })).toHaveAttribute("aria-valuenow", "25");
    expect(container.querySelectorAll(".progress-panel__blocks > span")).toHaveLength(28);
    expect(container.querySelectorAll(".progress-panel__blocks > .is-filled")).toHaveLength(7);
    expect(container.querySelectorAll(".progress-panel__blocks > .is-current")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveTextContent("Reading files");
    expect(screen.getByRole("status")).toHaveAttribute("aria-atomic", "true");
    expect(container.querySelector(".terminal-typing")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".terminal-cursor")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("24 KiB / 96 KiB")).toBeInTheDocument();
  });

  it.each([undefined, Number.NaN, Number.POSITIVE_INFINITY])("keeps unknown progress %s indeterminate", (progress) => {
    render(<ProgressPanel label="Encrypting archive" progress={progress} />);
    const meter = screen.getByRole("progressbar");
    expect(meter).not.toHaveAttribute("aria-valuenow");
    expect(meter).toHaveClass("is-indeterminate");
  });

  it.each([[-.2, "0"], [1.3, "100"]])("clamps reported progress %s to %s", (progress, expected) => {
    render(<ProgressPanel label="Reading" progress={progress as number} />);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", expected);
  });

  it("restarts typing only for a new stage, not for every byte update", () => {
    const { container, rerender } = render(<ProgressPanel label="Compressing files" progress={.2} />);
    const initialLine = container.querySelector(".terminal-typing");
    rerender(<ProgressPanel label="Compressing files" progress={.3} />);
    expect(container.querySelector(".terminal-typing")).toBe(initialLine);
    rerender(<ProgressPanel label="Encrypting archive" />);
    expect(container.querySelector(".terminal-typing")).not.toBe(initialLine);
    expect(screen.getByRole("status")).toHaveTextContent("Encrypting archive");
  });

  it("does not delay cancellation or schedule per-character JavaScript timers", () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    render(<ProgressPanel label="جارٍ تشفير الأرشيف" cancelLabel="إلغاء" onCancel={cancel} />);
    fireEvent.click(screen.getByRole("button", { name: "إلغاء" }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });
});
