// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Modal } from "./modal";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

function ModalHarness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Open dialog</button>
      <Modal
        open={open}
        title="Review vault"
        onClose={() => setOpen(false)}
        actions={<button onClick={() => setOpen(false)}>Confirm</button>}
      >
        <label>Password<input aria-label="Password" /></label>
        <button disabled>Disabled action</button>
        <div hidden><button>Hidden action</button></div>
        <div style={{ display: "none" }}><button>Collapsed action</button></div>
      </Modal>
      <button>Outside action</button>
    </>
  );
}

function openDialog() {
  const opener = screen.getByRole("button", { name: "Open dialog" });
  opener.focus();
  fireEvent.click(opener);
  return { opener, dialog: screen.getByRole("dialog", { name: "Review vault" }) };
}

describe("Modal keyboard behavior", () => {
  it("announces a named modal and focuses its container when opened", () => {
    render(<ModalHarness />);
    const { dialog } = openDialog();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
  });

  it("cycles Tab and Shift+Tab inside the dialog, excluding hidden and disabled controls", () => {
    render(<ModalHarness />);
    const { dialog } = openDialog();
    const close = within(dialog).getByRole("button", { name: "Close" });
    const password = within(dialog).getByRole("textbox", { name: "Password" });
    const confirm = within(dialog).getByRole("button", { name: "Confirm" });

    for (const expected of [close, password, confirm, close]) {
      fireEvent.keyDown(document, { key: "Tab" });
      expect(expected).toHaveFocus();
    }
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(password).toHaveFocus();
  });

  it("closes on Escape and restores the trigger and previous scroll state", () => {
    document.body.style.overflow = "scroll";
    render(<ModalHarness />);
    const { opener } = openDialog();
    const password = screen.getByRole("textbox", { name: "Password" });
    password.focus();
    fireEvent.keyDown(password, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(document.body.style.overflow).toBe("scroll");
  });

  it("restores focus after close-button and backdrop dismissal", () => {
    render(<ModalHarness />);
    const { opener } = openDialog();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(opener).toHaveFocus();

    const { dialog } = openDialog();
    fireEvent.mouseDown(dialog);
    expect(dialog).toBeInTheDocument();
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("prevents programmatic focus from escaping the open modal", () => {
    render(<ModalHarness />);
    openDialog();
    const password = screen.getByRole("textbox", { name: "Password" });
    password.focus();
    screen.getByRole("button", { name: "Outside action" }).focus();
    expect(password).toHaveFocus();
  });

  it("does not reset focus when the onClose callback changes on a rerender", () => {
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    const child = <input aria-label="Message" />;
    const { rerender } = render(<Modal open title="Preview" onClose={firstClose}>{child}</Modal>);
    const input = screen.getByRole("textbox", { name: "Message" });
    input.focus();
    rerender(<Modal open title="Preview" onClose={latestClose}>{child}</Modal>);
    expect(input).toHaveFocus();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(firstClose).not.toHaveBeenCalled();
    expect(latestClose).toHaveBeenCalledOnce();
  });

  it("does not consume IME Escape, browser shortcuts, or Escape handled by a child", () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Edit message" onClose={onClose}>
        <input aria-label="Editor" onKeyDown={(event) => event.preventDefault()} />
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    const editor = screen.getByRole("textbox", { name: "Editor" });
    fireEvent.keyDown(editor, { key: "Escape" });
    fireEvent.keyDown(dialog, { key: "Escape", isComposing: true });
    const browserShortcut = new KeyboardEvent("keydown", { key: "Tab", ctrlKey: true, cancelable: true, bubbles: true });
    dialog.dispatchEvent(browserShortcut);
    expect(browserShortcut.defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("keeps nested dialogs isolated and restores focus in the correct order", () => {
    function NestedHarness() {
      const [outerOpen, setOuterOpen] = useState(false);
      const [innerOpen, setInnerOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOuterOpen(true)}>Open outer</button>
          <Modal open={outerOpen} title="Outer" onClose={() => setOuterOpen(false)}>
            <button onClick={() => setInnerOpen(true)}>Open inner</button>
          </Modal>
          <Modal open={innerOpen} title="Inner" onClose={() => setInnerOpen(false)}>
            <input aria-label="Inner input" />
          </Modal>
        </>
      );
    }
    render(<NestedHarness />);
    const outerTrigger = screen.getByRole("button", { name: "Open outer" });
    outerTrigger.focus();
    fireEvent.click(outerTrigger);
    const innerTrigger = screen.getByRole("button", { name: "Open inner" });
    innerTrigger.focus();
    fireEvent.click(innerTrigger);
    expect(screen.getByRole("dialog", { name: "Inner" })).toHaveFocus();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Inner" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Outer" })).toBeInTheDocument();
    expect(innerTrigger).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(outerTrigger).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });
});
