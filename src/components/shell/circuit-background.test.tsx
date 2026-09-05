// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type TerminalStatus, TerminalStatusProvider, useTerminalStatus } from "@/context/terminal-status-context";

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

const pointerCapabilityQuery =
  "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (update: fast)";

function mockPointerCapability(initial = true) {
  let matches = initial;
  const query = new EventTarget() as MediaQueryList;
  Object.defineProperties(query, {
    matches: { get: () => matches },
    media: { value: pointerCapabilityQuery },
  });
  const add = vi.spyOn(query, "addEventListener");
  const remove = vi.spyOn(query, "removeEventListener");
  const matchMedia = vi.fn<Window["matchMedia"]>(() => query);
  vi.stubGlobal("matchMedia", matchMedia);
  return {
    add,
    remove,
    matchMedia,
    change(next: boolean) {
      matches = next;
      act(() => query.dispatchEvent(new Event("change")));
    },
  };
}

function mockFrames() {
  const callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 1;
  const request = vi.fn((callback: FrameRequestCallback) => {
    const id = nextId++;
    callbacks.set(id, callback);
    return id;
  });
  const cancel = vi.fn((id: number) => { callbacks.delete(id); });
  vi.stubGlobal("requestAnimationFrame", request);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  return {
    request,
    cancel,
    get pending() { return callbacks.size; },
    tick(timestamp: number) {
      const scheduled = Array.from(callbacks.values());
      callbacks.clear();
      act(() => { for (const callback of scheduled) callback(timestamp); });
    },
  };
}

function pointerSetup({ capable = true, hidden = false } = {}) {
  const visibility = mockVisibility(hidden ? "hidden" : "visible");
  const capability = mockPointerCapability(capable);
  const frames = mockFrames();
  vi.stubGlobal("innerWidth", 1024);
  vi.stubGlobal("innerHeight", 768);
  return { visibility, capability, frames };
}

function movePointer(x: number, y: number, pointerType = "mouse") {
  const event = new MouseEvent("pointermove", { bubbles: true, clientX: x, clientY: y });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  act(() => document.dispatchEvent(event));
}

function pointerOut(relatedTarget: EventTarget | null = null) {
  act(() => document.dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget })));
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

describe("circuit background", () => {
  it("is decorative, unfocusable, and contains only two empty pulse spans", () => {
    mockVisibility();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild!;
    expect(container.children).toHaveLength(1);
    expect(background).toHaveAttribute("aria-hidden", "true");
    expect(background).not.toHaveAttribute("tabindex");
    expect(background).not.toHaveAttribute("role");
    expect(background).not.toHaveAttribute("aria-live");
    expect(background.children).toHaveLength(2);
    for (const pulse of background.children) {
      expect(pulse.tagName).toBe("SPAN");
      expect(pulse).toBeEmptyDOMElement();
    }
    expect(background.querySelector(
      'a[href], button, input, select, textarea, [tabindex], [contenteditable]:not([contenteditable="false"]), audio[controls], video[controls], summary',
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

  it("toggles paused state on visibility changes without replacing or growing the DOM", () => {
    const visibility = mockVisibility();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild!;
    const pulses = Array.from(background.children);
    for (const next of ["hidden", "visible", "hidden", "hidden", "visible"] as const) {
      visibility.change(next);
      expect(container.firstElementChild).toBe(background);
      expect(background).toHaveAttribute("data-paused", String(next !== "visible"));
      expect(background.children).toHaveLength(2);
      expect(background.children[0]).toBe(pulses[0]);
      expect(background.children[1]).toBe(pulses[1]);
    }
  });

  it("renders a paused server snapshot without reading or subscribing to the document", () => {
    const { getter } = mockVisibility();
    getter.mockImplementation(() => { throw new Error("Server rendering must not read document visibility"); });
    const add = vi.spyOn(document, "addEventListener");
    const markup = renderToString(<CircuitBackground />);
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('data-paused="true"');
    expect(markup.match(/<span\b/g)).toHaveLength(2);
    expect(getter).not.toHaveBeenCalled();
    expect(add.mock.calls.filter(([type]) => type === "visibilitychange")).toHaveLength(0);
  });

  it("hydrates the paused server markup into the current visible state without replacing it", () => {
    mockVisibility();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const container = document.createElement("div");
    container.innerHTML = renderToString(<CircuitBackground />);
    const background = container.firstElementChild!;
    const pulses = Array.from(background.children);
    expect(background).toHaveAttribute("data-paused", "true");
    render(<CircuitBackground />, { container, hydrate: true });
    expect(container.firstElementChild).toBe(background);
    expect(background).toHaveAttribute("data-paused", "false");
    expect(background.children[0]).toBe(pulses[0]);
    expect(background.children[1]).toBe(pulses[1]);
    expect(errors).not.toHaveBeenCalled();
  });

  it("keeps one visibility subscription across rerenders and removes its exact callback on unmount", () => {
    const visibility = mockVisibility();
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const view = render(<CircuitBackground />);
    view.rerender(<CircuitBackground />);
    visibility.change("hidden");
    view.rerender(<CircuitBackground />);
    const registrations = add.mock.calls.filter(([type]) => type === "visibilitychange");
    expect(registrations).toHaveLength(1);
    expect(remove.mock.calls.filter(([type]) => type === "visibilitychange")).toHaveLength(0);
    view.unmount();
    expect(remove.mock.calls.filter(([type]) => type === "visibilitychange")).toEqual(registrations);
    visibility.change("visible");
    expect(add.mock.calls.filter(([type]) => type === "visibilitychange")).toEqual(registrations);
  });

  it("balances StrictMode replay subscriptions and leaves no visibility listener after cleanup", () => {
    const visibility = mockVisibility();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const view = render(<StrictMode><CircuitBackground /></StrictMode>);
    const registrations = add.mock.calls.filter(([type]) => type === "visibilitychange");
    const replayRemovals = remove.mock.calls.filter(([type]) => type === "visibilitychange");
    expect(registrations.length).toBeGreaterThanOrEqual(2);
    expect(registrations.length - replayRemovals.length).toBe(1);
    expect(replayRemovals).toEqual(registrations.slice(0, -1));
    visibility.change("hidden");
    expect(view.container.firstElementChild).toHaveAttribute("data-paused", "true");
    visibility.change("visible");
    expect(view.container.firstElementChild).toHaveAttribute("data-paused", "false");
    expect(add.mock.calls.filter(([type]) => type === "visibilitychange")).toEqual(registrations);
    view.unmount();
    expect(remove.mock.calls.filter(([type]) => type === "visibilitychange")).toEqual(registrations);
    visibility.change("hidden");
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("event-driven circuit pointer light", () => {
  it("centers the existing tile at clamped, rounded pointer coordinates without changing its two-span DOM", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild as HTMLDivElement;
    const pulses = Array.from(background.children);
    expect(frames.pending).toBe(0);
    movePointer(300.6, 400.2);
    expect(background).not.toHaveAttribute("data-pointer-active");
    frames.tick(0);
    expect(background).toHaveAttribute("data-pointer-active", "true");
    expect(background.style.getPropertyValue("--pointer-x")).toBe("149px");
    expect(background.style.getPropertyValue("--pointer-y")).toBe("248px");
    movePointer(-100, 2000);
    frames.tick(40);
    expect(background.style.getPropertyValue("--pointer-x")).toBe("-152px");
    expect(background.style.getPropertyValue("--pointer-y")).toBe("616px");
    movePointer(2000, -100);
    frames.tick(80);
    expect(background.style.getPropertyValue("--pointer-x")).toBe("872px");
    expect(background.style.getPropertyValue("--pointer-y")).toBe("-152px");
    expect(container.firstElementChild).toBe(background);
    expect(background.children).toHaveLength(2);
    expect(background.children[0]).toBe(pulses[0]);
    expect(background.children[1]).toBe(pulses[1]);
    expect(frames.pending).toBe(0);
  });

  it("coalesces a burst into one pending frame that paints only the latest position", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild as HTMLDivElement;
    const writes = vi.spyOn(background.style, "setProperty");
    for (let i = 0; i < 50; i++) {
      movePointer(200 + i, 300 + i);
      expect(frames.pending).toBe(1);
    }
    expect(frames.request).toHaveBeenCalledTimes(1);
    expect(writes).not.toHaveBeenCalled();
    frames.tick(0);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(background.style.getPropertyValue("--pointer-x")).toBe("97px");
    expect(background.style.getPropertyValue("--pointer-y")).toBe("197px");
    expect(frames.pending).toBe(0);
  });

  it("defers a rate-limited update, retains the latest coordinates, and stops requesting frames after painting", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild as HTMLDivElement;
    movePointer(200, 300);
    frames.tick(0);
    const writes = vi.spyOn(background.style, "setProperty");
    movePointer(400, 500);
    frames.tick(10);
    expect(writes).not.toHaveBeenCalled();
    expect(frames.pending).toBe(1);
    movePointer(700, 600);
    expect(frames.pending).toBe(1);
    frames.tick(25);
    expect(writes).not.toHaveBeenCalled();
    expect(frames.pending).toBe(1);
    frames.tick(34);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(background.style.getPropertyValue("--pointer-x")).toBe("548px");
    expect(background.style.getPropertyValue("--pointer-y")).toBe("448px");
    expect(frames.pending).toBe(0);
    const requestCount = frames.request.mock.calls.length;
    frames.tick(50);
    frames.tick(1000);
    expect(frames.request).toHaveBeenCalledTimes(requestCount);
    expect(writes).toHaveBeenCalledTimes(2);
  });

  it("paints no more than 30 times in a second of continuous high-frequency pointer input", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    const background = container.firstElementChild as HTMLDivElement;
    const paints: number[] = [];
    const writes = vi.spyOn(background.style, "setProperty");
    for (let timestamp = 0; timestamp < 1000; timestamp += 5) {
      movePointer(timestamp, 300);
      expect(frames.pending).toBe(1);
      const before = writes.mock.calls.length;
      frames.tick(timestamp);
      if (writes.mock.calls.length !== before) paints.push(timestamp);
      expect(frames.pending).toBeLessThanOrEqual(1);
    }
    expect(paints.length).toBeGreaterThan(1);
    expect(paints.length).toBeLessThanOrEqual(30);
    for (let i = 1; i < paints.length; i++) {
      expect(paints[i] - paints[i - 1]).toBeGreaterThanOrEqual(1000 / 30);
    }
    frames.tick(1040);
    expect(background.style.getPropertyValue("--pointer-x")).toBe("843px");
    expect(frames.pending).toBe(0);
  });

  it("ignores touch events even on a device that also supports a fine pointer", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    movePointer(300, 400, "touch");
    expect(frames.request).not.toHaveBeenCalled();
    expect(container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    movePointer(500, 600);
    movePointer(900, 700, "touch");
    frames.tick(0);
    expect((container.firstElementChild as HTMLElement).style.getPropertyValue("--pointer-x")).toBe("348px");
  });

  it.each(["coarse pointer", "no hover", "OS reduced motion", "slow display updates"])(
    "does not attach pointer handlers when the capability query rejects %s",
    () => {
      const { frames, capability } = pointerSetup({ capable: false });
      const add = vi.spyOn(document, "addEventListener");
      const addWindow = vi.spyOn(window, "addEventListener");
      render(<CircuitBackground />);
      expect(capability.matchMedia).toHaveBeenCalledWith(pointerCapabilityQuery);
      expect(add.mock.calls.filter(([type]) => type === "pointermove" || type === "pointerout")).toHaveLength(0);
      expect(addWindow.mock.calls.filter(([type]) => type === "blur")).toHaveLength(0);
      movePointer(300, 400);
      expect(frames.request).not.toHaveBeenCalled();
      // A single media listener lets an explicit capability/preference change re-enable the effect.
      expect(capability.add.mock.calls.filter(([type]) => type === "change")).toHaveLength(1);
    },
  );

  it("uses passive pointer listeners and does not resubscribe on unrelated rerenders", () => {
    pointerSetup();
    const add = vi.spyOn(document, "addEventListener");
    const view = render(<CircuitBackground />);
    view.rerender(<CircuitBackground />);
    for (const type of ["pointermove", "pointerout"]) {
      const registrations = add.mock.calls.filter(([event]) => event === type);
      expect(registrations).toHaveLength(1);
      expect(registrations[0][2]).toEqual({ passive: true });
    }
  });

  it("detaches and cancels immediately when media capability changes, then can reattach once", () => {
    const { frames, capability } = pointerSetup();
    const remove = vi.spyOn(document, "removeEventListener");
    const { container } = render(<CircuitBackground />);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    expect(frames.pending).toBe(1);
    capability.change(false);
    expect(frames.pending).toBe(0);
    expect(frames.cancel).toHaveBeenCalledTimes(1);
    expect(container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    for (const type of ["pointermove", "pointerout"]) {
      expect(remove.mock.calls.filter(([event]) => event === type)).toHaveLength(1);
    }
    movePointer(600, 500);
    expect(frames.pending).toBe(0);
    capability.change(true);
    capability.change(true);
    movePointer(600, 500);
    expect(frames.pending).toBe(1);
    frames.tick(1);
    expect(container.firstElementChild).toHaveAttribute("data-pointer-active", "true");
  });

  it("keeps internal pointer transitions active but resets and cancels when the pointer leaves the document", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    pointerOut(document.body);
    expect(container.firstElementChild).toHaveAttribute("data-pointer-active", "true");
    expect(frames.pending).toBe(1);
    pointerOut();
    expect(container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    expect(frames.pending).toBe(0);
    expect(frames.cancel).toHaveBeenCalledTimes(1);
    frames.tick(100);
    expect(container.firstElementChild).not.toHaveAttribute("data-pointer-active");
  });

  it("resets the light and cancels pending work on window blur", () => {
    const { frames } = pointerSetup();
    const { container } = render(<CircuitBackground />);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    frames.tick(10);
    expect(frames.pending).toBe(1);
    act(() => window.dispatchEvent(new Event("blur")));
    expect(container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    expect(frames.pending).toBe(0);
    expect(frames.cancel).toHaveBeenCalledTimes(1);
    movePointer(700, 600);
    frames.tick(11);
    expect(container.firstElementChild).toHaveAttribute("data-pointer-active", "true");
  });

  it("does not start hidden, and removes media/pointer work whenever the page becomes hidden", () => {
    const { frames, capability, visibility } = pointerSetup({ hidden: true });
    const { container } = render(<CircuitBackground />);
    expect(container.firstElementChild).toHaveAttribute("data-paused", "true");
    expect(capability.matchMedia).not.toHaveBeenCalled();
    movePointer(300, 400);
    expect(frames.pending).toBe(0);
    visibility.change("visible");
    expect(capability.matchMedia).toHaveBeenCalledTimes(1);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    visibility.change("hidden");
    expect(container.firstElementChild).toHaveAttribute("data-paused", "true");
    expect(container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    expect(frames.pending).toBe(0);
    expect(capability.remove.mock.calls).toEqual(capability.add.mock.calls);
    movePointer(700, 600);
    capability.change(true);
    expect(frames.pending).toBe(0);
    visibility.change("visible");
    movePointer(700, 600);
    expect(frames.pending).toBe(1);
  });

  it("skips pointer subscriptions for app reduced motion and cleans up when it is enabled during use", () => {
    const { frames, capability } = pointerSetup();
    const view = render(<CircuitBackground reduceMotion />);
    expect(capability.matchMedia).not.toHaveBeenCalled();
    expect(view.container.firstElementChild).toHaveAttribute("data-paused", "true");
    view.rerender(<CircuitBackground reduceMotion={false} />);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    view.rerender(<CircuitBackground reduceMotion />);
    expect(view.container.firstElementChild).toHaveAttribute("data-paused", "true");
    expect(view.container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    expect(frames.pending).toBe(0);
    expect(capability.remove.mock.calls).toEqual(capability.add.mock.calls);
    movePointer(700, 600);
    expect(frames.pending).toBe(0);
  });

  it("disables pointer work during actual WORKING status and resumes for completed/error states", () => {
    const { frames, capability } = pointerSetup();
    const view = render(<BackgroundWithStatus state="ready" />);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    view.rerender(<BackgroundWithStatus state="working" />);
    expect(view.container.firstElementChild).toHaveAttribute("data-paused", "true");
    expect(view.container.firstElementChild).not.toHaveAttribute("data-pointer-active");
    expect(frames.pending).toBe(0);
    expect(capability.remove.mock.calls).toEqual(capability.add.mock.calls);
    movePointer(700, 600);
    expect(frames.pending).toBe(0);
    for (const state of ["success", "error", "ready"] as const) {
      view.rerender(<BackgroundWithStatus state={state} />);
      expect(view.container.firstElementChild).toHaveAttribute("data-paused", "false");
      movePointer(700, 600);
      expect(frames.pending).toBe(1);
      frames.tick(100);
    }
  });

  it("balances all StrictMode subscriptions and cancels the final deferred frame on unmount", () => {
    const { frames, capability } = pointerSetup();
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const add = vi.spyOn(document, "addEventListener");
    const remove = vi.spyOn(document, "removeEventListener");
    const addWindow = vi.spyOn(window, "addEventListener");
    const removeWindow = vi.spyOn(window, "removeEventListener");
    const view = render(<StrictMode><CircuitBackground /></StrictMode>);
    for (const type of ["visibilitychange", "pointermove", "pointerout"]) {
      const registrations = add.mock.calls.filter(([event]) => event === type);
      const removals = remove.mock.calls.filter(([event]) => event === type);
      expect(registrations.length).toBeGreaterThanOrEqual(2);
      expect(registrations.length - removals.length).toBe(1);
    }
    expect(capability.add.mock.calls.length - capability.remove.mock.calls.length).toBe(1);
    movePointer(300, 400);
    frames.tick(0);
    movePointer(500, 600);
    frames.tick(10);
    expect(frames.pending).toBe(1);
    view.unmount();
    expect(frames.pending).toBe(0);
    expect(frames.cancel).toHaveBeenCalledTimes(1);
    for (const type of ["visibilitychange", "pointermove", "pointerout"]) {
      const registrations = add.mock.calls.filter(([event]) => event === type).map(([event, listener]) => [event, listener]);
      const removals = remove.mock.calls.filter(([event]) => event === type).map(([event, listener]) => [event, listener]);
      expect(removals).toEqual(registrations);
    }
    expect(removeWindow.mock.calls.filter(([type]) => type === "blur"))
      .toEqual(addWindow.mock.calls.filter(([type]) => type === "blur"));
    expect(capability.remove.mock.calls).toEqual(capability.add.mock.calls);
    movePointer(700, 600);
    capability.change(true);
    expect(frames.pending).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });
});
