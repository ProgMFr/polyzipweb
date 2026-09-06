// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider } from "@/context/workspace-context";
import { copyText } from "@/lib/browser/download";
import type { OperationsClient } from "@/lib/operations";

import { TextVaultScreen } from "./text-vault-screen";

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
  hideText: vi.fn<OperationsClient["hideText"]>(),
  revealText: vi.fn<OperationsClient["revealText"]>(),
  reset: vi.fn(),
  dispose: vi.fn(),
}));

vi.mock("@/lib/operations", async () => ({
  ...await vi.importActual<typeof import("@/lib/operations")>("@/lib/operations"),
  createOperationsClient: () => worker,
}));
vi.mock("@/lib/browser/download", () => ({ copyText: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function renderTextVault() {
  const result = render(<WorkspaceProvider><TextVaultScreen /></WorkspaceProvider>);
  await screen.findByRole("heading", { name: "Hidden text" });
  return result;
}

function enterHideInputs(message = "private message") {
  fireEvent.change(screen.getByRole("textbox", { name: "Message or encoded text" }), { target: { value: message } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "text-password-123" } });
  fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), { target: { value: "text-password-123" } });
}

function closeFeedback() {
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Close(?: and cancel operation)?$/ }));
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(copyText).mockResolvedValue(undefined);
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
});

describe("Hidden text screen Worker integration", () => {
  it("provides keyboard-scrollable input/output panes with the process action outside", async () => {
    await renderTextVault();
    for (const name of ["Text input and protection controls", "Text output and processing"]) {
      const pane = screen.getByRole("region", { name });
      expect(pane).toHaveAttribute("tabindex", "0");
      pane.focus();
      expect(pane).toHaveFocus();
      expect(pane).not.toContainElement(screen.getByRole("button", { name: "Process text" }));
    }
  });

  it("shows aligned input/output terminal regions with genuine empty-state controls", async () => {
    const { container } = await renderTextVault();
    expect(screen.getByRole("group", { name: "Input" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Output" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hide" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Reveal" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("textbox", { name: "Message or encoded text" })).toHaveAccessibleDescription("Message limit: 256 KiB of UTF-8 text.");
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Process text" })).toBeDisabled();
    expect(screen.getByText("Your encoded text will appear here.")).toBeInTheDocument();
    expect(container.querySelector("pre")).not.toBeInTheDocument();
    expect(worker.hideText).not.toHaveBeenCalled();
    expect(worker.revealText).not.toHaveBeenCalled();
  });

  it("starts with the former last decoy and supports custom visible text", async () => {
    worker.hideText.mockResolvedValue("custom-decoy-output");
    await renderTextVault();
    const decoySelect = screen.getByLabelText("Visible decoy text");
    const options = within(decoySelect).getAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Hello from PolyZip",
      "دار دور",
      "زار داوود دار ورود",
      "السلام عليكم ورحمة الله",
      "Custom decoy…",
    ]);
    expect(decoySelect).toHaveValue("Hello from PolyZip");
    expect(screen.queryByLabelText("Custom decoy text")).not.toBeInTheDocument();

    fireEvent.change(decoySelect, { target: { value: "custom" } });
    const customInput = screen.getByLabelText("Custom decoy text");
    expect(customInput).toHaveAttribute("required");
    enterHideInputs();
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    expect(await screen.findByRole("dialog", { name: "Operation failed" })).toHaveTextContent("Enter custom decoy text.");
    expect(worker.hideText).not.toHaveBeenCalled();
    closeFeedback();

    fireEvent.change(customInput, { target: { value: "  Routine service completed.  " } });
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));

    await screen.findByRole("dialog", { name: "Complete" });
    expect(worker.hideText.mock.calls[0][0]).toMatchObject({
      decoy: "Routine service completed.",
    });
  });

  it("keeps Arabic controls and automatic text direction in the terminal panes", async () => {
    localStorage.setItem("polyzip.locale", "ar");
    render(<WorkspaceProvider><TextVaultScreen /></WorkspaceProvider>);
    await screen.findByRole("heading", { name: "النص المخفي" });
    expect(document.documentElement).toHaveAttribute("dir", "rtl");
    expect(screen.getByRole("group", { name: "النتيجة" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "الرسالة أو النص المشفر" })).toHaveAttribute("dir", "auto");
    expect(screen.getByLabelText("كلمة المرور", { exact: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "إظهار" }));
    expect(screen.getByRole("button", { name: "إظهار" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByLabelText("تأكيد كلمة المرور", { exact: true })).not.toBeInTheDocument();
    expect(screen.getByText("ستظهر الرسالة المستخرجة هنا.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "نسخ" })).toBeDisabled();
  });

  it("ignores a stale copy confirmation after switching the terminal mode", async () => {
    const pendingCopy = deferred<void>();
    worker.hideText.mockResolvedValue("encoded copy result");
    vi.mocked(copyText).mockReturnValue(pendingCopy.promise);
    const { container } = await renderTextVault();
    enterHideInputs();
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByText("encoded copy result");
    closeFeedback();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    expect(copyText).toHaveBeenCalledWith("encoded copy result");
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    await act(async () => { pendingCopy.resolve(); await pendingCopy.promise; });
    expect(screen.queryByRole("button", { name: "Copied" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
    expect(container.querySelector("pre")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Message or encoded text" })).toHaveValue("private message");
  });

  it("delegates hiding, bounds visible output, copies the full result, and clears passwords", async () => {
    const completeOutput = "A".repeat(9_000);
    worker.hideText.mockResolvedValue(completeOutput);
    const { container } = await renderTextVault();
    enterHideInputs("  private message  ");
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));

    const completion = await screen.findByRole("dialog", { name: "Complete" });
    expect(completion).toHaveTextContent("Text hidden successfully.");
    expect(container).not.toContainElement(completion);
    closeFeedback();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("Output ready")).toBeInTheDocument();
    expect(worker.hideText.mock.calls[0][0]).toEqual({
      message: "private message", password: "text-password-123", decoy: "Hello from PolyZip",
    });
    expect(worker.hideText.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(container.querySelector("pre")?.textContent).toHaveLength(8_000);
    expect(screen.getByText("Preview is shortened. Copy includes the complete output.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    expect(screen.getByLabelText("Confirm password", { exact: true })).toHaveValue("");
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => expect(copyText).toHaveBeenCalledWith(completeOutput));
    expect(JSON.stringify(localStorage)).not.toContain("private message");
    expect(JSON.stringify(localStorage)).not.toContain("text-password-123");
  });

  it("cancels a pending hide and prevents its late result from replacing a newer successful operation", async () => {
    const stale = deferred<string>();
    worker.hideText.mockReturnValueOnce(stale.promise).mockResolvedValueOnce("fresh-output");
    const { container } = await renderTextVault();
    enterHideInputs("old private message");
    const input = screen.getByRole("textbox", { name: "Message or encoded text" });
    const processButton = screen.getByRole("button", { name: "Process text" });
    const outputPane = screen.getByRole("group", { name: "Output" });
    fireEvent.click(processButton);
    await waitFor(() => expect(worker.hideText).toHaveBeenCalledTimes(1));
    const oldSignal = worker.hideText.mock.calls[0][1]?.signal;
    expect(input).toBeDisabled();
    const processing = screen.getByRole("dialog", { name: "Processing" });
    expect(container).not.toContainElement(processing);
    expect(within(processing).getByRole("progressbar", { name: "Processing text locally…" })).toBeInTheDocument();
    expect(within(outputPane).queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    expect(within(processing).getByRole("button", { name: "Cancel" })).toBeEnabled();
    expect(processButton).toBeInTheDocument();
    expect(processButton).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(oldSignal?.aborted).toBe(true);
    expect(worker.reset).toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Notice" })).toHaveTextContent("Operation cancelled.");
    closeFeedback();
    expect(screen.getByRole("heading", { name: "Output" })).toBeInTheDocument();
    expect(container.querySelector("pre")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Process text" })).toBeEnabled();

    enterHideInputs("new private message");
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByText("fresh-output");
    await act(async () => { stale.resolve("stale-secret-output"); await stale.promise; });
    expect(container.querySelector("pre")).toHaveTextContent("fresh-output");
    expect(screen.queryByText("stale-secret-output")).not.toBeInTheDocument();
    expect(worker.hideText).toHaveBeenCalledTimes(2);
    expect(copyText).not.toHaveBeenCalled();
  });

  it("uses the reveal Worker operation, disables conflicting edits while busy, and clears its password", async () => {
    const pending = deferred<string>();
    worker.revealText.mockReturnValue(pending.promise);
    const { container } = await renderTextVault();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    expect(screen.queryByLabelText("Confirm password", { exact: true })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Message or encoded text" }), { target: { value: "encoded payload" } });
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "reveal-password" } });
    const hideButton = screen.getByRole("button", { name: "Hide" });
    const clearButton = screen.getByRole("button", { name: "Clear" });
    const passwordInput = screen.getByLabelText("Password", { exact: true });
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));

    await waitFor(() => expect(worker.revealText).toHaveBeenCalledTimes(1));
    expect(worker.revealText.mock.calls[0][0]).toEqual({ text: "encoded payload", password: "reveal-password" });
    expect(hideButton).toBeDisabled();
    expect(clearButton).toBeDisabled();
    expect(passwordInput).toBeDisabled();
    await act(async () => { pending.resolve("revealed private message"); await pending.promise; });
    expect(screen.getByRole("dialog", { name: "Complete" })).toHaveTextContent("Text revealed successfully.");
    closeFeedback();
    expect(container.querySelector("pre")).toHaveTextContent("revealed private message");
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Hide" })).toBeEnabled();
    expect(worker.hideText).not.toHaveBeenCalled();
  });

  it.each(["Close", "Escape"])("%s cancels processing and dismisses the popup without a replacement notice", async (action) => {
    const pending = deferred<string>();
    worker.hideText.mockReturnValue(pending.promise);
    const { container } = await renderTextVault();
    enterHideInputs();
    const actionBar = screen.getByRole("region", { name: "Text processing actions" });
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByRole("dialog", { name: "Processing" });
    const signal = worker.hideText.mock.calls[0][1]?.signal;

    if (action === "Escape") fireEvent.keyDown(document, { key: "Escape" });
    else closeFeedback();

    expect(signal?.aborted).toBe(true);
    expect(worker.reset).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Operation cancelled.")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(actionBar.contains(document.activeElement)).toBe(true);
    expect(screen.getByRole("button", { name: "Process text" })).toBeEnabled();
    expect(screen.getByRole("textbox", { name: "Message or encoded text" })).toHaveValue("private message");
    await act(async () => { pending.resolve("late hidden result"); await pending.promise; });
    expect(container.querySelector("pre")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows Worker errors in a dismissible popup and preserves inputs for retry", async () => {
    worker.hideText.mockRejectedValueOnce(new Error("Encryption failed.")).mockResolvedValueOnce("retried output");
    const { container } = await renderTextVault();
    enterHideInputs();
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    const errorDialog = await screen.findByRole("dialog", { name: "Operation failed" });
    expect(within(errorDialog).getByRole("alert")).toHaveTextContent("Encryption failed.");
    expect(container).not.toContainElement(errorDialog);
    expect(within(container).queryByRole("alert")).not.toBeInTheDocument();
    closeFeedback();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(worker.reset).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox", { name: "Message or encoded text" })).toHaveValue("private message");
    expect(screen.getByLabelText("Password", { exact: true })).toHaveValue("text-password-123");
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByRole("dialog", { name: "Complete" });
    closeFeedback();
    expect(container.querySelector("pre")).toHaveTextContent("retried output");
    expect(worker.hideText).toHaveBeenCalledTimes(2);
  });

  it("keeps complete output after a clipboard-error popup closes", async () => {
    worker.hideText.mockResolvedValue("complete copy result");
    vi.mocked(copyText).mockRejectedValueOnce(new Error("Permission denied"));
    const { container } = await renderTextVault();
    enterHideInputs();
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByRole("dialog", { name: "Complete" });
    closeFeedback();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    const dialog = await screen.findByRole("dialog", { name: "Operation failed" });
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Clipboard access was blocked by the browser.");
    closeFeedback();
    expect(container.querySelector("pre")).toHaveTextContent("complete copy result");
    expect(screen.getByRole("button", { name: "Copy" })).toBeEnabled();
    expect(worker.reset).not.toHaveBeenCalled();
  });

  it("localizes the processing popup and close-and-cancel control in Arabic", async () => {
    const pending = deferred<string>();
    worker.hideText.mockReturnValue(pending.promise);
    localStorage.setItem("polyzip.locale", "ar");
    render(<WorkspaceProvider><TextVaultScreen /></WorkspaceProvider>);
    await screen.findByRole("heading", { name: "النص المخفي" });
    fireEvent.change(screen.getByRole("textbox", { name: "الرسالة أو النص المشفر" }), { target: { value: "رسالة خاصة" } });
    fireEvent.change(screen.getByLabelText("كلمة المرور", { exact: true }), { target: { value: "text-password-123" } });
    fireEvent.change(screen.getByLabelText("تأكيد كلمة المرور", { exact: true }), { target: { value: "text-password-123" } });
    fireEvent.click(screen.getByRole("button", { name: "معالجة النص" }));
    const dialog = await screen.findByRole("dialog", { name: "جارٍ المعالجة" });
    expect(within(dialog).getByRole("progressbar", { name: "جارٍ معالجة النص محلياً…" })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "إغلاق وإلغاء العملية" }));
    expect(worker.hideText.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "الرسالة أو النص المشفر" })).toHaveValue("رسالة خاصة");
    await act(async () => { pending.resolve("late output"); await pending.promise; });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
