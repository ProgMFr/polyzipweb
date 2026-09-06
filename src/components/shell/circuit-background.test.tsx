// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, render } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type TerminalStatus,
  TerminalStatusProvider,
  useTerminalStatus,
} from "@/context/terminal-status-context";

import { CircuitBackground } from "./circuit-background";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mockVisibility(initial: DocumentVisibilityState = "visible") {
  let state = initial;
  const getter = vi.spyOn(document, "visibilityState", "get").mockImplementation(() => state);
  return {
    getter,
    change(next: DocumentVisibilityState) {
      state = next;
      act(() => document.dispatchEvent(new Event("visibilitychange")));
    },
  };
}

function PublishState({ state }: { state: TerminalStatus["state"] }) {
  useTerminalStatus({ state });
  return null;
}

function BackgroundWithStatus({ state }: { state: TerminalStatus["state"] }) {
  return (
    <TerminalStatusProvider>
      <PublishState state={state} />
      <CircuitBackground />
    </TerminalStatusProvider>
  );
}

describe("automatic circuit background", () => {
  it("renders an original decorative circuit with four edge-origin signal routes", () => {
    mockVisibility();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild!;
    const board = background.querySelector("svg")!;

    expect(background).toHaveAttribute("aria-hidden", "true");
    expect(background).not.toHaveAttribute("tabindex");
    expect(board).toHaveAttribute("viewBox", "0 0 1600 900");
    expect(board.querySelector("pattern")).toHaveAttribute("id", "polyzip-circuit-grid");
    expect(board.querySelectorAll("pattern path")).toHaveLength(11);
    expect(board.querySelectorAll("pattern circle")).toHaveLength(21);
    expect(board.querySelectorAll("[data-signal]")).toHaveLength(4);
    expect(board.querySelectorAll("circle").length).toBeGreaterThan(30);
    expect(background.querySelector(
      "a, button, input, select, textarea, [tabindex], [contenteditable]",
    )).toBeNull();
  });

  it.each([
    ["visible", "false"],
    ["hidden", "true"],
  ] as const)("uses the actual %s document state on the client", (visibility, paused) => {
    mockVisibility(visibility);
    const { container } = render(<CircuitBackground />);
    expect(container.firstElementChild).toHaveAttribute("data-paused", paused);
  });

  it("pauses and resumes on visibility changes without replacing the SVG", () => {
    const visibility = mockVisibility();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild!;
    const board = background.firstElementChild;

    visibility.change("hidden");
    expect(background).toHaveAttribute("data-paused", "true");
    visibility.change("visible");
    expect(background).toHaveAttribute("data-paused", "false");
    expect(background.firstElementChild).toBe(board);
  });

  it("renders a paused server snapshot without reading the document", () => {
    const { getter } = mockVisibility();
    getter.mockImplementation(() => { throw new Error("Server render must not read visibility"); });
    const add = vi.spyOn(document, "addEventListener");
    const markup = renderToString(<CircuitBackground />);

    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('data-paused="true"');
    expect(markup).toContain("data-signal=\"4\"");
    expect(getter).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
  });

  it("uses no pointer listeners, animation frames, timers, or canvas loop", () => {
    mockVisibility();
    const addDocument = vi.spyOn(document, "addEventListener");
    const addWindow = vi.spyOn(window, "addEventListener");
    const requestFrame = vi.fn();
    vi.stubGlobal("requestAnimationFrame", requestFrame);
    const { container } = render(<CircuitBackground />);

    expect(addDocument.mock.calls.filter(([type]) => type.startsWith("pointer"))).toHaveLength(0);
    expect(addWindow.mock.calls.filter(([type]) => type.startsWith("pointer"))).toHaveLength(0);
    expect(requestFrame).not.toHaveBeenCalled();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("pauses for the app setting and while a real file operation is working", () => {
    mockVisibility();
    const reduced = render(<CircuitBackground reduceMotion />);
    expect(reduced.container.firstElementChild).toHaveAttribute("data-paused", "true");
    reduced.unmount();

    const active = render(<BackgroundWithStatus state="working" />);
    expect(active.container.firstElementChild).toHaveAttribute("data-paused", "true");
    active.rerender(<BackgroundWithStatus state="success" />);
    expect(active.container.firstElementChild).toHaveAttribute("data-paused", "false");
  });

  it("cleans up its single visibility subscription", () => {
    mockVisibility();
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const view = render(<CircuitBackground />);
    const registrations = add.mock.calls.filter(([type]) => type === "visibilitychange");

    expect(registrations).toHaveLength(1);
    view.unmount();
    expect(remove.mock.calls.filter(([type]) => type === "visibilitychange")).toEqual(registrations);
  });
});
