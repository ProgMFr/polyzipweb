// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider, useWorkspace } from "@/context/workspace-context";
import { downloadBlob } from "@/lib/browser/download";
import type { OperationsClient } from "@/lib/operations";
import type { CreateVaultResult } from "@/lib/vault/browser-vault";
import { MAX_IN_MEMORY_BYTES, MAX_HIDDEN_FILE_BYTES } from "@/lib/vault/limits";

import { CreateVaultScreen } from "./create-vault-screen";

// Keep these workflow/validation tests immediate without replacing the real hook.
// terminal-presentation.integration.test.tsx verifies real-time terminal completion.
vi.mock("@/hooks/use-vault-operations", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/use-vault-operations")>("@/hooks/use-vault-operations");
  return {
    ...actual,
    useVaultOperations: function useImmediateVaultOperations(options: Parameters<typeof actual.useVaultOperations>[0]) {
      return actual.useVaultOperations({ ...options, minimumDurationMs: 0 });
    },
  };
});

const worker = vi.hoisted(() => ({
  create: vi.fn<OperationsClient["create"]>(),
  reset: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("@/lib/operations", async () => ({
  ...await vi.importActual<typeof import("@/lib/operations")>("@/lib/operations"),
  createOperationsClient: () => worker,
}));
vi.mock("@/lib/browser/download", () => ({ downloadBlob: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function createdVault(): CreateVaultResult {
  return {
    blob: new Blob(["worker-created-vault"]),
    fileName: "vault.png",
    analysis: {
      fileName: "vault.png", fileSize: 20, format: "v2", encrypted: true,
      payloadOffset: 3, payloadLength: 17, plainZipLength: 12,
      kdfIterations: 210_000, withinMemoryLimit: true,
    },
  };
}

function HistoryProbe() {
  const { history } = useWorkspace();
  return <output data-testid="history">{history.map((record) => `${record.kind}:${record.status}`).join(",")}</output>;
}

async function renderCreate() {
  const result = render(<WorkspaceProvider><CreateVaultScreen /><HistoryProbe /></WorkspaceProvider>);
  await screen.findByRole("heading", { name: "Create vault" });
  return result;
}

function chooseFiles(container: HTMLElement, count = 1) {
  const cover = new File(["cover"], "cover.png", { type: "image/png" });
  const files = Array.from({ length: count }, (_, index) => (
    new File(["x"], `file-${String(index).padStart(3, "0")}.txt`, { type: "text/plain" })
  ));
  fireEvent.change(container.querySelector('input[type="file"][accept]')!, { target: { files: [cover] } });
  fireEvent.change(container.querySelector('input[type="file"][multiple]:not([webkitdirectory])')!, { target: { files } });
  return { cover, files };
}

function enterPassword() {
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password-123" } });
  fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), { target: { value: "test-password-123" } });
}

async function confirmCreate() {
  fireEvent.click(screen.getByRole("button", { name: "Review & create" }));
  const review = await screen.findByRole("dialog", { name: "Review vault" });
  fireEvent.click(within(review).getByRole("button", { name: "Create vault" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

describe("Create screen Worker integration", () => {
  it("exposes keyboard-scrollable panes without putting the main action inside them", async () => {
    await renderCreate();
    const configuration = screen.getByRole("region", { name: "Vault configuration" });
    const manifest = screen.getByRole("region", { name: "Files" });
    const filesPanel = screen.getByRole("region", { name: "Files and actions" });
    for (const pane of [configuration, manifest, filesPanel]) {
      expect(pane).toHaveAttribute("tabindex", "0");
      pane.focus();
      expect(pane).toHaveFocus();
      expect(pane).not.toContainElement(screen.getByRole("button", { name: "Review & create" }));
    }
    expect(configuration).toContainElement(screen.getByLabelText("Confirm password", { exact: true }));
    expect(manifest).toContainElement(screen.getByRole("table", { name: "Files" }));
  });

  it("shows hidden-file capacity as a progress bar only after files are added", async () => {
    const { container } = await renderCreate();
    expect(screen.queryByRole("progressbar", { name: "Hidden-file capacity used" })).not.toBeInTheDocument();

    chooseFiles(container);
    const capacity = screen.getByRole("progressbar", { name: "Hidden-file capacity used" });
    expect(capacity).toHaveAttribute("max", String(MAX_HIDDEN_FILE_BYTES));
    expect(capacity).toHaveAttribute("value", "1");
    expect(capacity).toHaveAttribute("aria-valuetext", "1 B / 500 MiB");
    expect(screen.queryByText(/64 MiB cover/i)).not.toBeInTheDocument();
  });

  it("submits the selected files to the Worker, downloads its result, and clears passwords", async () => {
    const result = createdVault();
    worker.create.mockResolvedValue(result);
    const { container } = await renderCreate();
    const { cover, files } = chooseFiles(container);
    enterPassword();
    await confirmCreate();

    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(result.blob, result.fileName));
    expect(worker.create).toHaveBeenCalledTimes(1);
    expect(worker.create.mock.calls[0][0]).toEqual({
      cover, sources: [{ file: files[0], path: files[0].name }], password: "test-password-123",
    });
    expect(worker.create.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(screen.getByText("Vault created. Your download is ready.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    expect(screen.getByLabelText("Confirm password", { exact: true })).toHaveValue("");
    expect(screen.getByTestId("history")).toHaveTextContent("create:completed");
    expect(JSON.stringify(localStorage)).not.toContain("test-password-123");
  });

  it("cancels real hook state and ignores a late Worker result without downloading or recording success", async () => {
    const pending = deferred<CreateVaultResult>();
    // Deliberately ignores AbortSignal to simulate a late response racing cancel.
    worker.create.mockReturnValue(pending.promise);
    const { container } = await renderCreate();
    chooseFiles(container);
    enterPassword();
    await confirmCreate();
    await waitFor(() => expect(worker.create).toHaveBeenCalledTimes(1));
    const signal = worker.create.mock.calls[0][1]?.signal;
    expect(screen.getByRole("main")).not.toHaveAttribute("aria-busy");
    expect(container.querySelector('[aria-busy="true"]')).toContainElement(screen.getByRole("table", { name: "Files" }));
    const readingStatus = screen.getByText("Preparing vault", { selector: '[role="status"]' });
    expect(readingStatus.closest('[aria-busy="true"]')).toBeNull();
    act(() => {
      worker.create.mock.calls[0][1]?.onProgress?.({ operationId: "create-progress-test", stage: "encrypting", processedBytes: 3, totalBytes: 6 });
    });
    const encryptingStatus = screen.getByText("Encrypting data", { selector: '[role="status"]' });
    expect(encryptingStatus.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.getByRole("progressbar", { name: "Encrypting data" })).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByRole("button", { name: "Review & create" })).toBeDisabled();
    const popup = screen.getByRole("dialog", { name: "Processing" });
    expect(popup).toContainElement(within(popup).getByRole("progressbar"));
    expect(screen.getByRole("main")).not.toContainElement(popup);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: "Password protection" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "PDF" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(signal?.aborted).toBe(true);
    expect(worker.reset).toHaveBeenCalled();

    await act(async () => { pending.resolve(createdVault()); await pending.promise; });
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(screen.queryByText("Vault created. Your download is ready.")).not.toBeInTheDocument();
    expect(screen.getByText("Operation cancelled. No file was created.")).toBeInTheDocument();
    expect(screen.getByTestId("history")).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Review & create" })).toBeEnabled();
  });

  it("mounts at most 100 source rows and keeps all files accessible through pagination", async () => {
    const { container } = await renderCreate();
    chooseFiles(container, 205);
    const pageControls = screen.getByRole("navigation", { name: "File pages" });
    const manifest = screen.getByRole("table", { name: "Files" });
    expect(within(manifest).getAllByRole("row")).toHaveLength(101);
    expect(screen.getByText("file-000.txt")).toBeInTheDocument();
    expect(screen.queryByText("file-100.txt")).not.toBeInTheDocument();
    expect(pageControls).toHaveTextContent("1–100 / 205");

    fireEvent.click(within(pageControls).getByRole("button", { name: "Next" }));
    expect(within(manifest).getAllByRole("row")).toHaveLength(101);
    expect(screen.getByText("file-100.txt")).toBeInTheDocument();
    fireEvent.click(within(pageControls).getByRole("button", { name: "Next" }));
    expect(within(manifest).getAllByRole("row")).toHaveLength(6);
    expect(screen.getByText("file-204.txt")).toBeInTheDocument();
    expect(within(pageControls).getByRole("button", { name: "Next" })).toBeDisabled();
    fireEvent.click(within(pageControls).getByRole("button", { name: "Previous" }));
    expect(within(manifest).getAllByRole("row")).toHaveLength(101);
    expect(worker.create).not.toHaveBeenCalled();
  });

  it("uses real cover radios and clears the previous cover when changing its type", async () => {
    const { container } = await renderCreate();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: "Add files" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Add folder" })).toHaveLength(1);
    expect(container.querySelector('input[type="file"][accept]')).toHaveAttribute("hidden");
    expect(screen.getByRole("radio", { name: "Image" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Image" }).closest("label")?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[x]");
    expect(container.querySelector('input[type="file"][accept]')).toHaveAttribute("accept", "image/*");
    chooseFiles(container);
    expect(screen.getByText("cover.png")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "PDF" }));
    expect(screen.getByRole("radio", { name: "PDF" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Image" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Image" }).closest("label")?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[ ]");
    expect(screen.getByRole("radio", { name: "PDF" }).closest("label")?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[x]");
    expect(container.querySelector('input[type="file"][accept]')).toHaveAttribute("accept", ".pdf,application/pdf");
    expect(screen.queryByText("cover.png")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review & create" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "file-000.txt" })).toBeInTheDocument();
  });

  it("retains full names and size units for compact manifest rows", async () => {
    const { container } = await renderCreate();
    const samples = [
      { name: "a-long-filename-that-will-ellipsis-at-320px.txt", bytes: 256 * 1024, label: "256 KiB" },
      { name: "another-long-file-name-near-one-mebibyte.txt", bytes: 1024 * 1024 - 1, label: "1024 KiB" },
      { name: "a-file-with-fractional-mebibyte-size.txt", bytes: 12.5 * 1024 * 1024, label: "12.5 MiB" },
    ];
    const files = samples.map(({ name, bytes }) => {
      const file = new File(["x"], name, { type: "text/plain" });
      Object.defineProperty(file, "size", { value: bytes });
      return file;
    });
    fireEvent.change(container.querySelector('input[type="file"][multiple]:not([webkitdirectory])')!, {
      target: { files },
    });

    for (const { name, label } of samples) {
      const nameButton = screen.getByRole("button", { name });
      const row = nameButton.closest("tr")!;
      expect(nameButton).toHaveAttribute("title", name);
      expect(within(row).getByRole("cell", { name: label })).toHaveAttribute("title", label);
      expect(within(row).getByRole("button", { name: `Remove ${name}` })).toBeEnabled();
    }
    fireEvent.click(screen.getByRole("button", { name: `Remove ${samples[1].name}` }));
    expect(screen.queryByRole("button", { name: samples[1].name })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: samples[0].name })).toBeInTheDocument();
    expect(worker.create).not.toHaveBeenCalled();
  });

  it("moves the active manifest row with pointer and arrow keys and removes only the chosen file", async () => {
    const { container } = await renderCreate();
    chooseFiles(container, 3);
    const first = screen.getByRole("button", { name: "file-000.txt" });
    const second = screen.getByRole("button", { name: "file-001.txt" });
    const last = screen.getByRole("button", { name: "file-002.txt" });
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(second).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(second);
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(first).toHaveAttribute("aria-pressed", "false");
    expect(second.closest("tr")).toHaveAttribute("data-active", "true");
    fireEvent.keyDown(second, { key: "ArrowDown" });
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute("aria-pressed", "true");
    fireEvent.keyDown(last, { key: "Home" });
    expect(first).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Remove file-000.txt" }));
    expect(screen.queryByRole("button", { name: "file-000.txt" })).not.toBeInTheDocument();
    expect(second).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Total: 2 files")).toBeInTheDocument();
    expect(worker.create).not.toHaveBeenCalled();
  });

  it("keeps password protection native and does not retain a password after switching it off", async () => {
    await renderCreate();
    const protection = screen.getByRole("checkbox", { name: "Password protection" });
    expect(protection).toBeChecked();
    expect(protection.closest("label")?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[x]");
    enterPassword();
    expect(screen.getByText("passwords match")).toBeInTheDocument();
    fireEvent.click(protection);
    expect(protection).not.toBeChecked();
    expect(protection.closest("label")?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[ ]");
    expect(screen.queryByLabelText("Password", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByText("The ZIP payload will include an integrity checksum but no password.")).toBeInTheDocument();
    fireEvent.click(protection);
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    expect(screen.getByLabelText("Confirm password", { exact: true })).toHaveValue("");
  });

  it("rejects a duplicate-path batch without replacing existing manifest rows", async () => {
    const { container } = await renderCreate();
    chooseFiles(container, 2);
    const duplicates = [
      new File(["new"], "another.txt", { type: "text/plain" }),
      new File(["replace"], "FILE-000.txt", { type: "text/plain" }),
    ];
    fireEvent.change(container.querySelector('input[type="file"][multiple]:not([webkitdirectory])')!, {
      target: { files: duplicates },
    });
    expect(screen.getByText("Duplicate archive path: FILE-000.txt")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "another.txt" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "file-000.txt" })).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Files" })).getAllByRole("row")).toHaveLength(3);
  });

  it.each([MAX_HIDDEN_FILE_BYTES, MAX_HIDDEN_FILE_BYTES + 1])("validates the 500 MiB hidden-files boundary (%i bytes)", async (size) => {
    const { container } = await renderCreate();
    chooseFiles(container);
    enterPassword();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    const file = new File(["metadata-only"], "large.bin");
    Object.defineProperty(file, "size", { value: size });
    fireEvent.change(container.querySelector('input[type="file"][multiple]:not([webkitdirectory])')!, { target: { files: [file] } });
    if (size === MAX_HIDDEN_FILE_BYTES) {
      expect(screen.getByRole("button", { name: "large.bin" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Review & create" }));
      expect(await screen.findByRole("dialog", { name: "Review vault" })).toBeInTheDocument();
    } else {
      expect(screen.getByRole("alert")).toHaveTextContent("500 MiB");
      expect(screen.queryByRole("dialog", { name: "Review vault" })).not.toBeInTheDocument();
    }
    expect(worker.create).not.toHaveBeenCalled();
  });

  it("checks the separate cover cap before opening review or dispatching work", async () => {
    const { container } = await renderCreate();
    chooseFiles(container);
    enterPassword();
    const largeCover = new File(["cover"], "large.png", { type: "image/png" });
    // Model file metadata without allocating a 64 MiB buffer in a UI test.
    Object.defineProperty(largeCover, "size", { value: MAX_IN_MEMORY_BYTES + 1 });
    fireEvent.change(container.querySelector('input[type="file"][accept]')!, {
      target: { files: [largeCover] },
    });
    fireEvent.click(screen.getByRole("button", { name: "Review & create" }));
    expect(screen.getByText("Hidden files are limited to 500 MiB total; the cover is limited to 64 MiB.")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Operation failed" })).toContainElement(screen.getByRole("alert"));
    expect(screen.getByRole("main")).not.toContainElement(screen.getByRole("alert"));
    expect(screen.queryByRole("dialog", { name: "Review vault" })).not.toBeInTheDocument();
    expect(worker.create).not.toHaveBeenCalled();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it.each(["Close", "Escape"])("%s dismisses active creation, aborts work, and ignores late output", async (method) => {
    const pending = deferred<CreateVaultResult>();
    worker.create.mockReturnValue(pending.promise);
    const { container } = await renderCreate();
    chooseFiles(container);
    enterPassword();
    await confirmCreate();
    const popup = screen.getByRole("dialog", { name: "Processing" });
    const signal = worker.create.mock.calls[0][1]?.signal;
    if (method === "Close") fireEvent.click(within(popup).getByRole("button", { name: "Close and cancel operation" }));
    else fireEvent.keyDown(popup, { key: "Escape" });
    expect(signal?.aborted).toBe(true);
    expect(worker.reset).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Review & create" })).toHaveFocus();
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("test-password-123");
    await act(async () => { pending.resolve(createdVault()); await pending.promise; });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(downloadBlob).not.toHaveBeenCalled();
    expect(screen.getByTestId("history")).toBeEmptyDOMElement();
    expect(document.body.style.overflow).not.toBe("hidden");
  });

  it("keeps focus through completion and retains the download after closing success", async () => {
    const pending = deferred<CreateVaultResult>();
    const result = createdVault();
    worker.create.mockReturnValue(pending.promise);
    const { container } = await renderCreate();
    chooseFiles(container);
    enterPassword();
    await confirmCreate();
    const popup = screen.getByRole("dialog", { name: "Processing" });
    within(popup).getByRole("button", { name: "Cancel" }).focus();
    await act(async () => { pending.resolve(result); await pending.promise; });
    expect(screen.getByRole("dialog", { name: "Complete" })).toBe(popup);
    expect(popup).toHaveFocus();
    fireEvent.keyDown(popup, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(worker.reset).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Review & create" })).toHaveFocus();
    vi.mocked(downloadBlob).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));
    expect(downloadBlob).toHaveBeenCalledWith(result.blob, result.fileName);
  });

  it("closes an error without discarding inputs and allows a successful retry", async () => {
    worker.create.mockRejectedValueOnce(new Error("Archive processing failed"));
    const { container } = await renderCreate();
    chooseFiles(container);
    enterPassword();
    await confirmCreate();
    const popup = await screen.findByRole("dialog", { name: "Operation failed" });
    expect(within(popup).getByRole("alert")).toHaveTextContent("Archive processing failed");
    fireEvent.click(within(popup).getByRole("button", { name: "Close" }));
    expect(screen.getByLabelText("Confirm password", { exact: true })).toHaveValue("test-password-123");
    expect(screen.getByRole("button", { name: "file-000.txt" })).toBeInTheDocument();
    worker.create.mockResolvedValueOnce(createdVault());
    await confirmCreate();
    await screen.findByRole("dialog", { name: "Complete" });
    expect(worker.create).toHaveBeenCalledTimes(2);
  });
});
