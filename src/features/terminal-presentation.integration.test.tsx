// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider, useWorkspace } from "@/context/workspace-context";
import { copyText, downloadBlob } from "@/lib/browser/download";
import type { OperationsClient, OpenedVaultMetadata } from "@/lib/operations";
import type { CreateVaultResult, VaultAnalysis } from "@/lib/vault/browser-vault";

import { CreateVaultScreen } from "./create/create-vault-screen";
import { ExtractVaultScreen } from "./extract/extract-vault-screen";
import { TextVaultScreen } from "./text-vault/text-vault-screen";

// Exercise the real screens, operation hook, and terminal dialog. Only the
// expensive Worker boundary and browser download/clipboard APIs are mocked.
const worker = vi.hoisted(() => ({
  create: vi.fn<OperationsClient["create"]>(),
  analyze: vi.fn<OperationsClient["analyze"]>(),
  open: vi.fn<OperationsClient["open"]>(),
  downloadSelected: vi.fn<OperationsClient["downloadSelected"]>(),
  exportZip: vi.fn<OperationsClient["exportZip"]>(),
  preview: vi.fn<OperationsClient["preview"]>(),
  hideText: vi.fn<OperationsClient["hideText"]>(),
  revealText: vi.fn<OperationsClient["revealText"]>(),
  reset: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("@/lib/operations", async () => ({
  ...await vi.importActual<typeof import("@/lib/operations")>("@/lib/operations"),
  createOperationsClient: () => worker,
}));
vi.mock("@/lib/browser/download", () => ({ downloadBlob: vi.fn(), copyText: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

const analysis: VaultAnalysis = {
  fileName: "vault.png", fileSize: 20, format: "v2", encrypted: false,
  payloadOffset: 3, payloadLength: 17, plainZipLength: 12,
  kdfIterations: 0, withinMemoryLimit: true,
};

function createdVault(): CreateVaultResult {
  return { blob: new Blob(["vault"]), fileName: "vault.png", analysis };
}

function openedVault(): OpenedVaultMetadata {
  return {
    sessionId: "real-time-session", analysis,
    entries: [{ name: "report.txt", size: 2, compressedSize: 2, isDirectory: false }],
  };
}

function HistoryProbe() {
  const { history } = useWorkspace();
  return <output data-testid="history">{history.map((record) => `${record.kind}:${record.status}`).join(",")}</output>;
}

async function advance(milliseconds = 0) {
  await act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
}

async function renderScreen(content: ReactNode) {
  const result = render(<WorkspaceProvider>{content}<HistoryProbe /></WorkspaceProvider>);
  await advance();
  return result;
}

function beginCreate(container: HTMLElement) {
  fireEvent.change(container.querySelector('input[type="file"][accept]')!, {
    target: { files: [new File(["cover"], "cover.png", { type: "image/png" })] },
  });
  fireEvent.change(container.querySelector('input[type="file"][multiple]:not([webkitdirectory])')!, {
    target: { files: [new File(["secret"], "secret.txt", { type: "text/plain" })] },
  });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
  fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Review & create" }));
  fireEvent.click(within(screen.getByRole("dialog", { name: "Review vault" })).getByRole("button", { name: "Create vault" }));
}

function beginText() {
  fireEvent.change(screen.getByRole("textbox", { name: "Message or encoded text" }), { target: { value: "private message" } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
  fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), { target: { value: "test-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Process text" }));
}

function beginExtract(container: HTMLElement) {
  fireEvent.change(container.querySelector('input[type="file"]')!, {
    target: { files: [new File(["vault"], "vault.png", { type: "image/png" })] },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
  worker.create.mockResolvedValue(createdVault());
  worker.analyze.mockResolvedValue(analysis);
  worker.open.mockResolvedValue(openedVault());
  worker.hideText.mockResolvedValue("encoded text result");
  vi.mocked(copyText).mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.clearAllTimers();
  vi.useRealTimers();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("data-reduce-motion");
});

describe("real-time terminal presentation in operation screens", () => {
  it("finishes a fast Create operation immediately after the Worker resolves", async () => {
    const { container } = await renderScreen(<CreateVaultScreen />);
    beginCreate(container);
    await advance();
    expect(worker.create).toHaveBeenCalledOnce();
    expect(downloadBlob).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog", { name: "Complete" })).toBeInTheDocument();
    expect(screen.getByTestId("history")).toHaveTextContent("create:completed");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("stays open for genuinely slow work and completes without an extra hold", async () => {
    const pending = deferred<CreateVaultResult>();
    worker.create.mockReturnValue(pending.promise);
    const { container } = await renderScreen(<CreateVaultScreen />);
    beginCreate(container);
    await advance(8_000);
    expect(screen.getByRole("dialog", { name: "Processing" })).toBeInTheDocument();
    expect(downloadBlob).not.toHaveBeenCalled();
    await act(async () => { pending.resolve(createdVault()); await pending.promise; });
    expect(downloadBlob).toHaveBeenCalledOnce();
    expect(screen.getByRole("dialog", { name: "Complete" })).toBeInTheDocument();
  });

  it("retains genuine Worker steps without generating presentation steps", async () => {
    worker.create.mockImplementation(async (_options, controls) => {
      for (const stage of ["reading", "compressing", "deriving-key", "encrypting", "signing", "assembling"] as const) {
        controls?.onProgress?.({ operationId: "real-stages", stage, phase: "started", processedBytes: 0, totalBytes: 16 });
        controls?.onProgress?.({ operationId: "real-stages", stage, phase: "completed", processedBytes: 16, totalBytes: 16 });
      }
      return createdVault();
    });
    const { container } = await renderScreen(<CreateVaultScreen />);
    beginCreate(container);
    await advance();
    const log = screen.getByRole("list", { name: "Operation steps" });
    expect(within(log).getAllByRole("listitem")).toHaveLength(6);
    expect(log).toHaveTextContent("Deriving encryption keys");
    expect(log.querySelectorAll('[data-status="done"]')).toHaveLength(6);
  });

  it("makes fast text and Extract results available as soon as real work resolves", async () => {
    const text = await renderScreen(<TextVaultScreen />);
    beginText();
    await advance();
    expect(text.container.querySelector("pre")).toHaveTextContent("encoded text result");
    cleanup();

    const extract = await renderScreen(<ExtractVaultScreen />);
    beginExtract(extract.container);
    await advance();
    expect(screen.getByRole("checkbox", { name: "report.txt" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Processing" })).not.toBeInTheDocument();
  });

  it.each(["create", "extract", "text"])("shows a %s Worker error immediately", async (feature) => {
    const error = new Error("Immediate Worker failure");
    let container: HTMLElement;
    if (feature === "create") {
      worker.create.mockRejectedValue(error);
      ({ container } = await renderScreen(<CreateVaultScreen />));
      beginCreate(container);
    } else if (feature === "extract") {
      worker.analyze.mockRejectedValue(error);
      ({ container } = await renderScreen(<ExtractVaultScreen />));
      beginExtract(container);
    } else {
      worker.hideText.mockRejectedValue(error);
      ({ container } = await renderScreen(<TextVaultScreen />));
      beginText();
    }
    await advance();
    expect(screen.getByRole("dialog", { name: "Operation failed" })).toHaveTextContent("Immediate Worker failure");
    expect(downloadBlob).not.toHaveBeenCalled();
  });
});
