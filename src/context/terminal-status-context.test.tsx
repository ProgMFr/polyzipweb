// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type TerminalStatus,
  TerminalStatusProvider,
  useTerminalStatus,
  useTerminalStatusValue,
} from "./terminal-status-context";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Publisher({ value }: { value: TerminalStatus }) {
  useTerminalStatus(value);
  return null;
}

function ReadStatus({ onRender }: { onRender?: () => void }) {
  const { state, fileCount, totalBytes, detail } = useTerminalStatusValue();
  onRender?.();
  return (
    <output aria-label="Terminal status snapshot">
      {JSON.stringify({ state, fileCount, totalBytes, detail })}
    </output>
  );
}

function snapshot() {
  return JSON.parse(screen.getByRole("status", { name: "Terminal status snapshot" }).textContent ?? "null");
}

function Owners({ older, newer }: { older?: TerminalStatus; newer?: TerminalStatus }) {
  return (
    <TerminalStatusProvider>
      {older ? <Publisher key="older" value={older} /> : null}
      {newer ? <Publisher key="newer" value={newer} /> : null}
      <ReadStatus />
    </TerminalStatusProvider>
  );
}

function InlinePublisher() {
  const [revision, setRevision] = useState(0);
  // A fresh object on each unrelated render must not broadcast a new value.
  useTerminalStatus({ state: "working", fileCount: 3, totalBytes: 4096, detail: "Reading files" });
  return <button onClick={() => setRevision((value) => value + 1)}>Rerender {revision}</button>;
}

describe("terminal status owner lifecycle", () => {
  it("starts ready with no invented file counts or metadata", () => {
    render(<TerminalStatusProvider><ReadStatus /></TerminalStatusProvider>);
    expect(snapshot()).toEqual({ state: "ready" });
  });

  it("is a safe no-op without a provider, including updates and unmount", () => {
    const view = render(<><Publisher value={{ state: "working", fileCount: 2 }} /><ReadStatus /></>);
    expect(snapshot()).toEqual({ state: "ready" });
    view.rerender(<><Publisher value={{ state: "error", detail: "Cannot open archive" }} /><ReadStatus /></>);
    expect(snapshot()).toEqual({ state: "ready" });
    expect(() => view.unmount()).not.toThrow();
  });

  it("publishes live metadata and removes old fields instead of merging stale values", () => {
    const view = render(<Owners older={{ state: "working", fileCount: 5, totalBytes: 8192, detail: "Reading" }} />);
    expect(snapshot()).toEqual({ state: "working", fileCount: 5, totalBytes: 8192, detail: "Reading" });
    view.rerender(<Owners older={{ state: "success", fileCount: 0, totalBytes: 0, detail: "No files selected" }} />);
    expect(snapshot()).toEqual({ state: "success", fileCount: 0, totalBytes: 0, detail: "No files selected" });
    view.rerender(<Owners older={{ state: "ready", detail: "Session preferences" }} />);
    expect(snapshot()).toEqual({ state: "ready", detail: "Session preferences" });
  });

  it("does not let an older owner's cleanup clear a newer owner's status", () => {
    const older: TerminalStatus = { state: "working", fileCount: 2, detail: "Opening archive" };
    const newer: TerminalStatus = { state: "ready", detail: "Session preferences" };
    const view = render(<Owners older={older} />);
    expect(snapshot()).toEqual(older);
    view.rerender(<Owners older={older} newer={newer} />);
    expect(snapshot()).toEqual(newer);
    view.rerender(<Owners newer={newer} />);
    expect(snapshot()).toEqual(newer);
    view.rerender(<Owners />);
    expect(snapshot()).toEqual({ state: "ready" });
  });

  it("cleans up and publishes the next page in the same route transition", () => {
    const view = render(<Owners older={{ state: "error", fileCount: 7, totalBytes: 42, detail: "Previous page" }} />);
    view.rerender(<Owners newer={{ state: "working", detail: "New page" }} />);
    expect(snapshot()).toEqual({ state: "working", detail: "New page" });
    view.rerender(<Owners />);
    expect(snapshot()).toEqual({ state: "ready" });
  });

  it("does not rebroadcast unchanged metadata for unrelated inline-object rerenders", () => {
    const reads = vi.fn();
    render(
      <TerminalStatusProvider>
        <InlinePublisher />
        <ReadStatus onRender={reads} />
      </TerminalStatusProvider>,
    );
    expect(snapshot()).toEqual({ state: "working", fileCount: 3, totalBytes: 4096, detail: "Reading files" });
    reads.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Rerender 0" }));
    fireEvent.click(screen.getByRole("button", { name: "Rerender 1" }));
    expect(screen.getByRole("button", { name: "Rerender 2" })).toBeInTheDocument();
    expect(reads).not.toHaveBeenCalled();
  });

  it("survives StrictMode setup/cleanup replay without a render loop or stale cleanup", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const reads = vi.fn();
    function tree(showPublisher: boolean) {
      return (
        <StrictMode>
          <TerminalStatusProvider>
            {showPublisher ? <InlinePublisher /> : null}
            <ReadStatus onRender={reads} />
          </TerminalStatusProvider>
        </StrictMode>
      );
    }
    const view = render(tree(true));
    expect(snapshot()).toEqual({ state: "working", fileCount: 3, totalBytes: 4096, detail: "Reading files" });
    // Leave room for React's development replay without fixing a brittle exact count.
    expect(reads.mock.calls.length).toBeLessThan(20);
    reads.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Rerender 0" }));
    expect(reads).not.toHaveBeenCalled();
    view.rerender(tree(false));
    expect(snapshot()).toEqual({ state: "ready" });
    expect(errors).not.toHaveBeenCalled();
    expect(() => view.unmount()).not.toThrow();
  });
});
