// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider } from "@/context/workspace-context";
import { downloadBlob } from "@/lib/browser/download";
import { MAX_RASTER_PREVIEW_BYTES, type ArchiveEntryMetadata, type OpenedVaultMetadata, type OperationsClient } from "@/lib/operations";
import type { VaultAnalysis } from "@/lib/vault/browser-vault";
import { VaultError } from "@/lib/vault/errors";

import { ExtractVaultScreen } from "./extract-vault-screen";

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
  analyze: vi.fn<OperationsClient["analyze"]>(),
  open: vi.fn<OperationsClient["open"]>(),
  downloadSelected: vi.fn<OperationsClient["downloadSelected"]>(),
  exportZip: vi.fn<OperationsClient["exportZip"]>(),
  preview: vi.fn<OperationsClient["preview"]>(),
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

function analysis(encrypted = false): VaultAnalysis {
  return {
    fileName: "protected.png", fileSize: 100, format: "v2", encrypted,
    payloadOffset: 10, payloadLength: 90, plainZipLength: 80,
    kdfIterations: encrypted ? 210_000 : 0, withinMemoryLimit: true,
  };
}

function entry(name: string, size = 10, isDirectory = false): ArchiveEntryMetadata {
  return Object.freeze({ name, size, compressedSize: size, isDirectory });
}

// No inflated entry.data or retained zipBytes are available to the screen.
function opened(entries: ArchiveEntryMetadata[], encrypted = false): OpenedVaultMetadata {
  return { sessionId: "worker-session-1", analysis: analysis(encrypted), entries };
}

async function renderExtract() {
  const result = render(<WorkspaceProvider><ExtractVaultScreen /></WorkspaceProvider>);
  await screen.findByRole("heading", { name: "Inspect and extract" });
  return result;
}

function chooseArchive(container: HTMLElement) {
  const file = new File(["archive-fixture"], "protected.png", { type: "image/png" });
  fireEvent.change(container.querySelector('input[type="file"]')!, { target: { files: [file] } });
  return file;
}

async function openMetadata(container: HTMLElement, entries: ArchiveEntryMetadata[]) {
  worker.analyze.mockResolvedValue(analysis());
  worker.open.mockResolvedValue(opened(entries));
  chooseArchive(container);
  await screen.findByRole("button", { name: /^Extract selected/ });
}

function closeFeedbackDialog() {
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: /^Close(?: and cancel operation)?$/ }));
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

describe("Extract screen metadata-only Worker integration", () => {
  it("allows a disk-capable large vault beyond the legacy memory limit", async () => {
    const { container } = await renderExtract();
    worker.analyze.mockResolvedValue({ ...analysis(), withinMemoryLimit: false, withinProcessingLimit: true, fileSize: 500 * 1024 * 1024 });
    worker.open.mockResolvedValue(opened([entry("large.bin", 500 * 1024 * 1024)]));
    chooseArchive(container);
    await screen.findByRole("button", { name: /^Extract selected/ });
    expect(worker.open).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("provides named keyboard-scrollable desktop inspection and archive panes", async () => {
    await renderExtract();
    for (const name of ["Vault inspection and unlock controls", "Archive contents and actions"]) {
      const pane = screen.getByRole("region", { name });
      expect(pane).toHaveAttribute("tabindex", "0");
      pane.focus();
      expect(pane).toHaveFocus();
    }
    expect(screen.getByRole("region", { name: "Archive contents and actions" }))
      .toContainElement(screen.getByRole("table", { name: "Archive manifest" }));
  });

  it("shows an empty terminal manifest with native headers and no fabricated files", async () => {
    const { container } = await renderExtract();
    const manifest = screen.getByRole("table", { name: "Archive manifest" });
    expect(within(manifest).getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "ascending");
    expect(within(manifest).getByRole("columnheader", { name: "Type" })).toBeInTheDocument();
    expect(within(manifest).getByRole("columnheader", { name: "Size" })).toBeInTheDocument();
    expect(within(manifest).getByText("Choose a vault to inspect its files.")).toBeInTheDocument();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(screen.getByRole("textbox", { name: "Search files" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Select all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Choose" })).toBeEnabled();
    expect(container.querySelector('input[type="file"]')).toHaveAttribute("hidden");
    expect(container.querySelector('input[type="file"]')).toHaveAttribute("tabindex", "-1");
    expect(worker.analyze).not.toHaveBeenCalled();
    expect(worker.open).not.toHaveBeenCalled();
  });

  it("reflects native checkbox selection and sort direction in the terminal table", async () => {
    const { container } = await renderExtract();
    await openMetadata(container, [entry("b.pdf"), entry("a.txt")]);
    const manifest = screen.getByRole("table", { name: "Archive manifest" });
    const firstCheckbox = within(manifest).getByRole("checkbox", { name: "a.txt" });
    expect(firstCheckbox.closest("tr")).toHaveAttribute("data-selected", "true");
    expect(firstCheckbox).toHaveAttribute("type", "checkbox");
    expect(firstCheckbox).not.toHaveAttribute("hidden");
    expect(firstCheckbox.parentElement?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[x]");
    firstCheckbox.focus();
    expect(firstCheckbox).toHaveFocus();
    fireEvent.click(firstCheckbox);
    expect(firstCheckbox).not.toBeChecked();
    expect(firstCheckbox.closest("tr")).toHaveAttribute("data-selected", "false");
    expect(firstCheckbox.parentElement?.querySelector('[aria-hidden="true"]')).toHaveTextContent("[ ]");
    expect(screen.getByRole("button", { name: "Extract selected (1)" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Sort" }));
    expect(within(manifest).getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "descending");
    const rows = within(manifest).getAllByRole("row");
    expect(rows[1]).toHaveTextContent("b.pdf");
    expect(rows[2]).toHaveTextContent("a.txt");
    expect(within(rows[1]).getByRole("button", { name: "Preview" })).toHaveAccessibleDescription("b.pdf");
    expect(worker.downloadSelected).not.toHaveBeenCalled();
  });

  it("shows one terminal progress popup while keeping the disabled download action in place", async () => {
    const pending = deferred<{ blob: Blob; fileName: string }>();
    worker.downloadSelected.mockReturnValue(pending.promise);
    const { container } = await renderExtract();
    await openMetadata(container, [entry("report.txt")]);
    fireEvent.click(screen.getByRole("button", { name: "Extract selected (1)" }));
    await waitFor(() => expect(worker.downloadSelected).toHaveBeenCalledTimes(1));
    const dialog = screen.getByRole("dialog", { name: "Processing" });
    expect(container).not.toContainElement(dialog);
    expect(dialog).toContainElement(screen.getByRole("progressbar"));
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    expect(screen.getByRole("progressbar", { name: "Processing archive locally…" })).not.toHaveAttribute("aria-valuenow");
    expect(screen.getAllByRole("button", { name: "Cancel" })).toHaveLength(1);
    expect(within(container).getByRole("button", { name: /^Extract selected/ })).toBeDisabled();
    expect(within(container).getByRole("checkbox", { name: "report.txt" })).toBeDisabled();
    expect(within(container).getByText("Browser downloads: one file directly, or a ZIP for multiple files.")).toBeInTheDocument();

    const signal = worker.downloadSelected.mock.calls[0][1]?.signal;
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Notice" })).toHaveTextContent(/Operation cancelled and archive session released/);
    closeFeedbackDialog();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen file" })).toBeEnabled();
    await act(async () => {
      pending.resolve({ blob: new Blob(["stale selection"]), fileName: "report.txt" });
      await pending.promise;
    });
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("unlocks without retaining a session password and delegates selected downloads/export to the Worker", async () => {
    const metadata = opened([entry("a.txt"), entry("b.bin"), entry("folder/", 0, true)], true);
    const selectedDownload = { blob: new Blob(["selected files"]), fileName: "selected.zip" };
    const zipDownload = { blob: new Blob(["original ZIP"]), fileName: "original.zip" };
    worker.analyze.mockResolvedValue(analysis(true));
    worker.open.mockResolvedValue(metadata);
    worker.downloadSelected.mockResolvedValue(selectedDownload);
    worker.exportZip.mockResolvedValue(zipDownload);
    const { container } = await renderExtract();
    const file = chooseArchive(container);
    await screen.findByRole("button", { name: "Unlock" });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "private-session-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    const extract = await screen.findByRole("button", { name: "Extract selected (2)" });
    expect(worker.open.mock.calls[0][0]).toEqual({ file, password: "private-session-password" });
    expect(screen.queryByLabelText("Password", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "folder/" })).toBeDisabled();
    fireEvent.click(extract);
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(selectedDownload.blob, selectedDownload.fileName));
    expect(worker.downloadSelected.mock.calls[0][0]).toEqual({ sessionId: metadata.sessionId, names: ["a.txt", "b.bin"] });
    expect(worker.downloadSelected.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(screen.getByRole("dialog", { name: "Complete" })).toBeInTheDocument();
    const resetsBeforeDismiss = worker.reset.mock.calls.length;
    closeFeedbackDialog();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(worker.reset).toHaveBeenCalledTimes(resetsBeforeDismiss);
    expect(screen.getByRole("checkbox", { name: "a.txt" })).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Export ZIP" }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(zipDownload.blob, zipDownload.fileName));
    expect(worker.exportZip.mock.calls[0][0]).toBe(metadata.sessionId);
    expect(JSON.stringify(localStorage)).not.toContain("private-session-password");
    expect(JSON.stringify(sessionStorage)).not.toContain("private-session-password");
    expect(screen.getByRole("dialog", { name: "Complete" })).toHaveTextContent("ZIP export is ready.");
    closeFeedbackDialog();

    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    chooseArchive(container);
    await screen.findByRole("button", { name: "Unlock" });
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    expect(worker.reset).toHaveBeenCalled();
  });

  it("cancels an open session and ignores metadata returned after cancellation", async () => {
    const pending = deferred<OpenedVaultMetadata>();
    worker.analyze.mockResolvedValue(analysis());
    worker.open.mockReturnValue(pending.promise);
    const { container } = await renderExtract();
    chooseArchive(container);
    await waitFor(() => expect(worker.open).toHaveBeenCalledTimes(1));
    const signal = worker.open.mock.calls[0][1]?.signal;
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(signal?.aborted).toBe(true);
    expect(worker.reset).toHaveBeenCalled();

    await act(async () => { pending.resolve(opened([entry("late-secret.txt")])); await pending.promise; });
    expect(screen.queryByText("late-secret.txt")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Extract selected/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Integrity verified")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Notice" })).toHaveTextContent(/Operation cancelled and archive session released/);
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("limits mounted entries to 100 and applies filtered selection across paginated metadata", async () => {
    const entries = Array.from({ length: 205 }, (_, index) => entry(`file-${String(index).padStart(3, "0")}.txt`));
    worker.downloadSelected.mockResolvedValue({ blob: new Blob(["selection"]), fileName: "selection.zip" });
    const { container } = await renderExtract();
    await openMetadata(container, entries);
    const pages = screen.getByRole("navigation", { name: "File pages" });
    expect(screen.getAllByRole("checkbox")).toHaveLength(100);
    expect(screen.getByRole("button", { name: "Extract selected (205)" })).toBeEnabled();
    fireEvent.click(within(pages).getByRole("button", { name: "Next" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(100);
    expect(screen.getByText("file-100.txt")).toBeInTheDocument();
    fireEvent.click(within(pages).getByRole("button", { name: "Next" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(pages).toHaveTextContent("201–205 / 205");

    fireEvent.change(screen.getByRole("textbox", { name: "Search files" }), { target: { value: "file-20" } });
    await waitFor(() => expect(screen.queryByRole("navigation", { name: "File pages" })).not.toBeInTheDocument());
    expect(screen.getAllByRole("checkbox")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Extract selected (205)" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.getByRole("button", { name: "Extract selected (0)" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "file-200.txt" }));
    expect(screen.getByRole("checkbox", { name: "file-200.txt" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Extract selected (1)" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Extract selected (5)" }));
    await waitFor(() => expect(worker.downloadSelected).toHaveBeenCalledTimes(1));
    expect(worker.downloadSelected.mock.calls[0][0]).toEqual({
      sessionId: "worker-session-1", names: entries.slice(200).map((item) => item.name),
    });
  });

  it("renders a bounded text page and uses the Worker nextOffset for next/previous navigation", async () => {
    // A page can end before 64 KiB to avoid splitting a UTF-8 sequence.
    const firstBytes = new Uint8Array(65_533).fill(65);
    const first = { bytes: firstBytes, offset: 0, totalBytes: 65_537, truncated: true, nextOffset: 65_533 };
    const last = { bytes: new Uint8Array([84, 65, 73, 76]), offset: 65_533, totalBytes: 65_537, truncated: false, nextOffset: null };
    worker.preview.mockResolvedValueOnce(first).mockResolvedValueOnce(last).mockResolvedValueOnce(first);
    const { container } = await renderExtract();
    await openMetadata(container, [entry("large.txt", 65_537)]);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    let dialog = await screen.findByRole("dialog", { name: "large.txt" });
    expect(dialog.querySelector("pre")?.textContent).toHaveLength(65_533);
    expect(dialog.querySelector("pre")!.textContent!.length).toBeLessThanOrEqual(64 * 1024);
    expect(worker.preview.mock.calls[0][0]).toEqual({ sessionId: "worker-session-1", name: "large.txt", kind: "text", offset: 0 });
    expect(within(dialog).getByRole("button", { name: "Previous page" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Next page" }));
    dialog = await screen.findByRole("dialog", { name: "large.txt" });
    await waitFor(() => expect(dialog.querySelector("pre")).toHaveTextContent("TAIL"));
    expect(worker.preview.mock.calls[1][0].offset).toBe(first.nextOffset);
    expect(within(dialog).getByRole("button", { name: "Next page" })).toBeDisabled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Previous page" }));
    dialog = await screen.findByRole("dialog", { name: "large.txt" });
    await waitFor(() => expect(dialog.querySelector("pre")?.textContent).toHaveLength(65_533));
    expect(worker.preview.mock.calls[2][0].offset).toBe(0);
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("refuses oversized raster previews before Worker dispatch without losing selection or download access", async () => {
    const download = { blob: new Blob(["complete raster"]), fileName: "huge.png" };
    worker.downloadSelected.mockResolvedValue(download);
    const { container } = await renderExtract();
    await openMetadata(container, [entry("huge.png", MAX_RASTER_PREVIEW_BYTES + 1)]);
    const resetsBefore = worker.reset.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    const dialog = await screen.findByRole("dialog", { name: "huge.png" });
    expect(dialog).toHaveTextContent("This file exceeds the preview limit.");
    expect(worker.preview).not.toHaveBeenCalled();
    expect(worker.reset).toHaveBeenCalledTimes(resetsBefore);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "huge.png" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Extract selected (1)" }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(download.blob, download.fileName));
    expect(worker.downloadSelected.mock.calls[0][0]).toEqual({ sessionId: "worker-session-1", names: ["huge.png"] });
    expect(worker.reset).toHaveBeenCalledTimes(resetsBefore);
  });

  it("treats a Worker size-limit preview refusal as recoverable and preserves the opened session", async () => {
    worker.preview.mockRejectedValue(new VaultError("size-limit-exceeded", "Preview exceeds its size budget."));
    const download = { blob: new Blob(["full entry"]), fileName: "photo.png" };
    worker.downloadSelected.mockResolvedValue(download);
    const { container } = await renderExtract();
    await openMetadata(container, [entry("photo.png", 1_024)]);
    const resetsBefore = worker.reset.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));

    const dialog = await screen.findByRole("dialog", { name: "photo.png" });
    expect(dialog).toHaveTextContent("This file exceeds the preview limit.");
    expect(worker.preview).toHaveBeenCalledTimes(1);
    expect(worker.reset).toHaveBeenCalledTimes(resetsBefore);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("checkbox", { name: "photo.png" })).toBeChecked();
    expect(screen.getByText("Integrity verified")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Extract selected (1)" }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledWith(download.blob, download.fileName));
    expect(worker.downloadSelected.mock.calls[0][0]).toEqual({ sessionId: "worker-session-1", names: ["photo.png"] });
    expect(worker.reset).toHaveBeenCalledTimes(resetsBefore);
  });

  it.each(["Close", "Escape"])("%s cancels pending work quietly and ignores its late response", async (dismiss) => {
    const pending = deferred<OpenedVaultMetadata>();
    worker.analyze.mockResolvedValue(analysis());
    worker.open.mockReturnValue(pending.promise);
    const { container } = await renderExtract();
    const choose = screen.getByRole("button", { name: "Choose" });
    choose.focus();
    chooseArchive(container);
    await waitFor(() => expect(worker.open).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog", { name: "Processing" })).toBeInTheDocument();
    const signal = worker.open.mock.calls[0][1]?.signal;
    const resetsBeforeDismiss = worker.reset.mock.calls.length;

    if (dismiss === "Close") closeFeedbackDialog();
    else fireEvent.keyDown(document, { key: "Escape" });

    expect(signal?.aborted).toBe(true);
    expect(worker.reset).toHaveBeenCalledTimes(resetsBeforeDismiss + 1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText(/Operation cancelled/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen file" })).toBeEnabled();
    expect(choose).toHaveFocus();

    await act(async () => {
      pending.resolve(opened([entry("late-secret.txt")]));
      await pending.promise;
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("late-secret.txt")).not.toBeInTheDocument();
    expect(downloadBlob).not.toHaveBeenCalled();
  });

  it("keeps unlock retry reachable after dismissing a terminal error without retaining the failed password", async () => {
    worker.analyze.mockResolvedValue(analysis(true));
    worker.open.mockRejectedValueOnce(new Error("Incorrect password."))
      .mockResolvedValueOnce(opened([entry("report.txt")], true));
    const { container } = await renderExtract();
    chooseArchive(container);
    await screen.findByRole("button", { name: "Unlock" });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "wrong-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    const errorDialog = await screen.findByRole("dialog", { name: "Operation failed" });
    expect(errorDialog).toHaveTextContent("Incorrect password.");
    expect(container).not.toContainElement(errorDialog);
    expect(within(container).queryByText("Incorrect password.")).not.toBeInTheDocument();
    closeFeedbackDialog();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "correct-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await screen.findByRole("button", { name: "Extract selected (1)" });
    expect(screen.getByRole("checkbox", { name: "report.txt" })).toBeChecked();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Password", { exact: true })).not.toBeInTheDocument();
  });

  it("replaces a paginated preview with a single progress dialog and cancels without resurrecting either popup", async () => {
    const first = { bytes: new Uint8Array([65]), offset: 0, totalBytes: 2, truncated: true, nextOffset: 1 };
    const pending = deferred<{ bytes: Uint8Array<ArrayBuffer>; offset: number; totalBytes: number; truncated: boolean; nextOffset: null }>();
    worker.preview.mockResolvedValueOnce(first).mockReturnValueOnce(pending.promise);
    const { container } = await renderExtract();
    await openMetadata(container, [entry("paged.txt", 2)]);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const previewDialog = await screen.findByRole("dialog", { name: "paged.txt" });
    fireEvent.click(within(previewDialog).getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(worker.preview).toHaveBeenCalledTimes(2));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "Processing" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "paged.txt" })).not.toBeInTheDocument();
    const signal = worker.preview.mock.calls[1][1]?.signal;
    closeFeedbackDialog();
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reopen file" })).toBeEnabled();

    await act(async () => {
      pending.resolve({ bytes: new Uint8Array([66]), offset: 1, totalBytes: 2, truncated: false, nextOffset: null });
      await pending.promise;
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("paged.txt")).not.toBeInTheDocument();
  });

  it("leaves reopening and preview retry available after a preview error closes the old session", async () => {
    worker.preview.mockRejectedValueOnce(new Error("Preview could not be read."))
      .mockResolvedValueOnce({ bytes: new Uint8Array([79, 75]), offset: 0, totalBytes: 2, truncated: false, nextOffset: null });
    const { container } = await renderExtract();
    await openMetadata(container, [entry("retry.txt", 2)]);
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const errorDialog = await screen.findByRole("dialog", { name: "Operation failed" });
    expect(errorDialog).toHaveTextContent("Preview could not be read.");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByRole("dialog", { name: "retry.txt" })).not.toBeInTheDocument();
    closeFeedbackDialog();
    fireEvent.click(screen.getByRole("button", { name: "Reopen file" }));
    await screen.findByRole("button", { name: "Extract selected (1)" });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const previewDialog = await screen.findByRole("dialog", { name: "retry.txt" });
    expect(previewDialog.querySelector("pre")).toHaveTextContent("OK");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});
