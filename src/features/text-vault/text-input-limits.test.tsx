// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkspaceProvider } from "@/context/workspace-context";
import type { OperationsClient } from "@/lib/operations";
import { MAX_TEXT_CARRIER_CHARACTERS, MAX_TEXT_MESSAGE_BYTES } from "@/lib/text-vault/limits";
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

vi.mock("@/lib/operations", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/operations")>(),
  createOperationsClient: () => worker,
}));

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const readClipboard = vi.fn<() => Promise<string>>();

beforeEach(() => {
  vi.resetAllMocks();
  worker.hideText.mockResolvedValue("encoded output");
  worker.revealText.mockResolvedValue("decoded output");
  readClipboard.mockResolvedValue("");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { readText: readClipboard },
  });
  localStorage.clear();
  localStorage.setItem("polyzip.locale", "en");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("dir");
  document.documentElement.removeAttribute("lang");
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
});

async function renderScreen() {
  render(<WorkspaceProvider><TextVaultScreen /></WorkspaceProvider>);
  await screen.findByRole("heading", { name: "Hidden text" });
  return screen.getByRole("textbox", { name: "Message or encoded text" }) as HTMLTextAreaElement;
}

function pasteEvent(field: HTMLTextAreaElement, text: string) {
  const event = createEvent.paste(field, {
    bubbles: true,
    cancelable: true,
    clipboardData: { getData: () => text },
  });
  fireEvent(field, event);
  return event;
}

function closeFeedback() {
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
}

describe("Text Vault input bounds", () => {
  it("uses mode-aware native maxlength values", async () => {
    const field = await renderScreen();
    expect(field.maxLength).toBe(MAX_TEXT_MESSAGE_BYTES);
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    expect(field.maxLength).toBe(MAX_TEXT_CARRIER_CHARACTERS);
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(field.maxLength).toBe(MAX_TEXT_MESSAGE_BYTES);
  });

  it("rejects an oversized toolbar paste before replacing the current message", async () => {
    const field = await renderScreen();
    fireEvent.change(field, { target: { value: "keep this message" } });
    readClipboard.mockResolvedValue("A".repeat(MAX_TEXT_MESSAGE_BYTES + 1));
    fireEvent.click(screen.getByRole("button", { name: "Paste" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("256 KiB limit");
    expect(field).toHaveValue("keep this message");
    expect(worker.hideText).not.toHaveBeenCalled();
    expect(worker.revealText).not.toHaveBeenCalled();
  });

  it("rejects oversized change events without mounting their string", async () => {
    const field = await renderScreen();
    fireEvent.change(field, { target: { value: "existing" } });
    fireEvent.change(field, { target: { value: "B".repeat(MAX_TEXT_MESSAGE_BYTES + 1) } });
    expect(field).toHaveValue("existing");
    expect(screen.getByRole("alert")).toHaveTextContent("256 KiB limit");
    expect(worker.hideText).not.toHaveBeenCalled();
  });

  it("rejects native carrier paste instead of letting maxlength silently truncate encrypted text", async () => {
    const field = await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    fireEvent.change(field, { target: { value: "keep existing carrier" } });
    field.setSelectionRange(0, field.value.length);
    const event = pasteEvent(field, "C".repeat(MAX_TEXT_CARRIER_CHARACTERS + 1));
    expect(event.defaultPrevented).toBe(true);
    expect(field).toHaveValue("keep existing carrier");
    expect(screen.getByRole("alert")).toHaveTextContent("paste was not truncated");
    expect(worker.revealText).not.toHaveBeenCalled();
  });

  it("checks the complete post-paste length, including unselected existing input", async () => {
    const field = await renderScreen();
    fireEvent.change(field, { target: { value: "prefix" } });
    field.setSelectionRange(field.value.length, field.value.length);
    const event = pasteEvent(field, "D".repeat(MAX_TEXT_MESSAGE_BYTES));
    expect(event.defaultPrevented).toBe(true);
    expect(field).toHaveValue("prefix");
    expect(screen.getByRole("alert")).toHaveTextContent("256 KiB limit");
  });

  it("allows an exactly-at-limit native replacement when selected text makes room", async () => {
    const field = await renderScreen();
    fireEvent.change(field, { target: { value: "replace me" } });
    field.setSelectionRange(0, field.value.length);
    const replacement = "E".repeat(MAX_TEXT_MESSAGE_BYTES);
    expect(pasteEvent(field, replacement).defaultPrevented).toBe(false);
    // jsdom does not perform the native insertion; deliver its resulting change.
    fireEvent.change(field, { target: { value: replacement } });
    expect(field.value.length).toBe(MAX_TEXT_MESSAGE_BYTES);
    expect(field.value[0]).toBe("E");
    expect(field.value.at(-1)).toBe("E");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("accepts an exactly-at-limit carrier toolbar paste in full", async () => {
    const field = await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    readClipboard.mockResolvedValue("F".repeat(MAX_TEXT_CARRIER_CHARACTERS));
    fireEvent.click(screen.getByRole("button", { name: "Paste" }));
    // Await the clipboard continuation without querying or printing a2Mi string.
    await screen.findByDisplayValue((value) => value.length === MAX_TEXT_CARRIER_CHARACTERS);
    expect(field.value.length).toBe(MAX_TEXT_CARRIER_CHARACTERS);
    expect(field.value.at(-1)).toBe("F");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("preserves a larger reveal input on mode change and blocks Hide processing until corrected", async () => {
    const field = await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    const carrier = "G".repeat(MAX_TEXT_MESSAGE_BYTES + 1);
    fireEvent.change(field, { target: { value: carrier } });
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    expect(field.maxLength).toBe(MAX_TEXT_MESSAGE_BYTES);
    expect(field.value.length).toBe(carrier.length);
    expect(screen.getByRole("alert")).toHaveTextContent("256 KiB limit");
    closeFeedback();
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
    fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    expect(worker.hideText).not.toHaveBeenCalled();
    expect(field.value.length).toBe(carrier.length);
    closeFeedback();

    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByText("decoded output");
    expect(worker.revealText.mock.calls[0][0].text.length).toBe(carrier.length);
    expect(field.value.length).toBe(carrier.length);
  });

  it("allows incremental deletion of a preserved oversized input without allowing growth or processing", async () => {
    const field = await renderScreen();
    fireEvent.click(screen.getByRole("button", { name: "Reveal" }));
    const carrier = "H".repeat(MAX_TEXT_MESSAGE_BYTES + 10);
    fireEvent.change(field, { target: { value: carrier } });
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    closeFeedback();
    fireEvent.change(field, { target: { value: carrier.slice(0, -1) } });
    expect(field.value.length).toBe(MAX_TEXT_MESSAGE_BYTES + 9);
    expect(screen.getByRole("alert")).toHaveTextContent("256 KiB limit");
    closeFeedback();

    fireEvent.change(field, { target: { value: carrier } });
    expect(field.value.length).toBe(MAX_TEXT_MESSAGE_BYTES + 9);
    closeFeedback();
    fireEvent.change(screen.getByLabelText("Password", { exact: true }), { target: { value: "test-password" } });
    fireEvent.change(screen.getByLabelText("Confirm password", { exact: true }), { target: { value: "test-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    expect(worker.hideText).not.toHaveBeenCalled();
    closeFeedback();

    fireEvent.change(field, { target: { value: carrier.slice(0, MAX_TEXT_MESSAGE_BYTES) } });
    expect(field.value.length).toBe(MAX_TEXT_MESSAGE_BYTES);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Process text" }));
    await screen.findByText("encoded output");
    expect(worker.hideText).toHaveBeenCalledTimes(1);
  });
});
