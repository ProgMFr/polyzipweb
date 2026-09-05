// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScrambleNavLink } from "./scramble-nav-link";

vi.mock("next/link", () => ({ default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a {...props} /> }));

let clock: number;
let nextFrame: number;
let osReduceMotion: boolean;
let hidden: boolean;
let frames: Map<number, FrameRequestCallback>;
let motionListeners: Set<() => void>;

beforeEach(() => {
  clock = 0;
  nextFrame = 0;
  osReduceMotion = false;
  hidden = false;
  frames = new Map();
  motionListeners = new Set();
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(Math, "random").mockReturnValue(0);
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++nextFrame, callback); return nextFrame; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return osReduceMotion; },
    addEventListener: (_type: string, listener: () => void) => motionListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => motionListeners.delete(listener),
  }));
});

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function advanceTo(now: number) {
  act(() => {
    clock = now;
    const pending = [...frames.values()];
    frames.clear();
    pending.forEach((callback) => callback(now));
  });
}
function view(active = false, reduceMotion = false, label = "Hidden text") {
  return <ScrambleNavLink href="/text-vault" label={label} active={active} reduceMotion={reduceMotion} />;
}
function output(link: HTMLElement) { return link.querySelector(".scramble-label__output")!; }
function hover(link: HTMLElement, pointerType = "mouse") {
  // jsdom does not supply PointerEvent; preserve the real pointer type explicitly.
  const event = new Event("pointerover", { bubbles: true });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(link, event);
}
function clickWithoutNavigation(link: HTMLElement) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  event.preventDefault();
  fireEvent(link, event);
}

describe("navigation text scrambling", () => {
  it("stays idle until hover, progressively resolves, then stops with a stable accessible name", () => {
    render(view());
    const link = screen.getByRole("link", { name: "Hidden text" });
    expect(frames.size).toBe(0);
    hover(link);
    expect(frames.size).toBe(1);
    advanceTo(16);
    expect(output(link)).toHaveTextContent("000000 0000");
    expect(link).toHaveAccessibleName("Hidden text");
    expect(link).toHaveAttribute("href", "/text-vault");
    expect(link.querySelector(".scramble-label__measure")).toHaveTextContent("Hidden text");
    advanceTo(270);
    expect(output(link)).toHaveTextContent(/^Hidde/);
    advanceTo(550);
    expect(output(link)).toHaveTextContent("Hidden text");
    expect(output(link)).not.toHaveAttribute("data-scrambling");
    expect(frames.size).toBe(0);
  });

  it("does not animate on mount, route activation, focus, or click", () => {
    const { rerender } = render(view(true));
    expect(frames.size).toBe(0);
    rerender(view(false));
    rerender(view(true));
    const link = screen.getByRole("link", { name: "Hidden text" });
    expect(link).toHaveAttribute("aria-current", "page");
    act(() => link.focus());
    clickWithoutNavigation(link);
    expect(frames.size).toBe(0);
    expect(output(link)).toHaveTextContent("Hidden text");
  });

  it("ignores touch and pen contact, including their focus and click events", () => {
    render(view());
    const link = screen.getByRole("link", { name: "Hidden text" });
    for (const pointerType of ["touch", "pen"]) {
      hover(link, pointerType);
      fireEvent.pointerDown(link);
      act(() => link.focus());
      fireEvent.pointerUp(link);
      clickWithoutNavigation(link);
      expect(frames.size).toBe(0);
      expect(output(link)).toHaveTextContent("Hidden text");
    }
  });

  it("does not stack hover loops or restart a finished effect on click", () => {
    render(view());
    const link = screen.getByRole("link", { name: "Hidden text" });
    hover(link);
    hover(link);
    expect(frames.size).toBe(1);
    advanceTo(550);
    clickWithoutNavigation(link);
    expect(frames.size).toBe(0);
  });

  it.each(["app", "OS"])("does not animate with %s reduced motion enabled", (source) => {
    osReduceMotion = source === "OS";
    render(view(true, source === "app"));
    const link = screen.getByRole("link", { name: "Hidden text" });
    hover(link);
    fireEvent.focus(link);
    expect(frames.size).toBe(0);
    expect(output(link)).toHaveTextContent("Hidden text");
  });

  it("cancels immediately when reduced motion changes or the page is hidden", () => {
    const { rerender } = render(view(true));
    const link = screen.getByRole("link", { name: "Hidden text" });
    hover(link);
    advanceTo(16);
    act(() => { osReduceMotion = true; motionListeners.forEach((listener) => listener()); });
    expect(frames.size).toBe(0);
    expect(output(link)).toHaveTextContent("Hidden text");
    osReduceMotion = false;
    hover(link);
    rerender(view(true, true));
    expect(frames.size).toBe(0);
    rerender(view(true, false));
    expect(frames.size).toBe(0);
    hover(link);
    expect(frames.size).toBe(1);
    act(() => { hidden = true; document.dispatchEvent(new Event("visibilitychange")); });
    expect(frames.size).toBe(0);
    hover(link);
    expect(frames.size).toBe(0);
  });

  it("restores the label on pointer exit even while focused and releases callbacks on unmount", () => {
    const { unmount } = render(view());
    const link = screen.getByRole("link", { name: "Hidden text" });
    hover(link);
    advanceTo(16);
    act(() => link.focus());
    expect(document.activeElement).toBe(link);
    fireEvent.pointerLeave(link);
    expect(output(link)).toHaveTextContent("Hidden text");
    expect(frames.size).toBe(0);
    hover(link);
    unmount();
    expect(frames.size).toBe(0);
    expect(motionListeners.size).toBe(0);
  });

  it("handles translated labels and never splits combining marks when revealing", () => {
    const { rerender } = render(view());
    rerender(view(false, false, "نص مخفي"));
    const link = screen.getByRole("link", { name: "نص مخفي" });
    expect(output(link)).toHaveTextContent("نص مخفي");
    hover(link);
    advanceTo(550);
    expect(output(link)).toHaveTextContent("نص مخفي");
    rerender(view(false, false, "A\u0301B"));
    hover(link);
    advanceTo(830);
    expect(output(link).textContent).toBe("A\u03010");
  });

  it("limits DOM text updates while the browser supplies 60 FPS callbacks", () => {
    render(view(true));
    const link = screen.getByRole("link", { name: "Hidden text" });
    hover(link);
    advanceTo(16);
    const mutate = vi.spyOn(output(link), "textContent", "set");
    advanceTo(32);
    advanceTo(48);
    expect(mutate).not.toHaveBeenCalled();
    advanceTo(64);
    expect(mutate).toHaveBeenCalledOnce();
  });
});
