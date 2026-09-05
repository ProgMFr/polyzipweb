"use client";

import { useEffect, useId, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MdClose } from "react-icons/md";

export interface ModalProps {
  open: boolean;
  title: ReactNode;
  children: ReactNode;
  onClose: () => void;
  actions?: ReactNode;
  closeLabel?: string;
  closeContent?: ReactNode;
  className?: string;
  dismissOnBackdrop?: boolean;
  returnFocusRef?: RefObject<HTMLElement | null>;
}

interface OpenDialog {
  element: HTMLDivElement;
  returnFocus: HTMLElement | null;
}

const openDialogs: OpenDialog[] = [];
let originalBodyOverflow = "";
const subscribeToClient = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

const focusableSelector = [
  "a[href]",
  "area[href]",
  "button",
  "input",
  "select",
  "textarea",
  "iframe",
  "summary",
  "[tabindex]",
  '[contenteditable]:not([contenteditable="false"])',
  "audio[controls]",
  "video[controls]",
].join(",");

function tabStops(dialog: HTMLDivElement) {
  const candidates = Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector)).filter(
    (element) => {
      const editableWithoutTabIndex = element.hasAttribute("contenteditable") &&
        element.getAttribute("contenteditable") !== "false" && !element.hasAttribute("tabindex");
      if (
        (element.tabIndex < 0 && !editableWithoutTabIndex) ||
        element.matches(':disabled, input[type="hidden"]')
      ) return false;

      // Checking ancestors also excludes controls inside collapsed or hidden
      // content without relying on layout measurements (e.g. getClientRects).
      for (let node: HTMLElement | null = element; node; node = node.parentElement) {
        const style = window.getComputedStyle(node);
        if (
          node.hidden ||
          node.inert ||
          node.getAttribute("aria-hidden") === "true" ||
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.visibility === "collapse"
        ) return false;
        if (node.tagName === "DETAILS" && !node.hasAttribute("open")) {
          const summary = node.querySelector(":scope > summary");
          if (!summary?.contains(element)) return false;
        }
        if (node === dialog) break;
      }
      return true;
    },
  );

  return candidates.filter((element) => {
    if (!(element instanceof HTMLInputElement) || element.type !== "radio" || !element.name) {
      return true;
    }
    const group = candidates.filter((candidate) => (
      candidate instanceof HTMLInputElement &&
      candidate.type === "radio" &&
      candidate.name === element.name &&
      candidate.form === element.form
    )) as HTMLInputElement[];
    return element === (group.find((radio) => radio.checked) ?? group[0]);
  }).sort((left, right) => {
    const order = (element: HTMLElement) => element.tabIndex > 0 ? element.tabIndex : Infinity;
    return order(left) - order(right);
  });
}

export function Modal({
  open, title, children, onClose, actions, closeLabel = "Close", closeContent,
  className = "", dismissOnBackdrop = true, returnFocusRef,
}: ModalProps) {
  // Portals must not render on the server or during the initial hydration pass.
  const mounted = useSyncExternalStore(subscribeToClient, clientSnapshot, serverSnapshot);
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open || !mounted) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const record: OpenDialog = {
      element: dialog,
      returnFocus: returnFocusRef?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null),
    };
    if (openDialogs.length === 0) originalBodyOverflow = document.body.style.overflow;
    openDialogs.push(record);
    document.body.style.overflow = "hidden";
    let lastFocused: HTMLElement = dialog;
    const isActiveDialog = () => openDialogs[openDialogs.length - 1] === record;
    dialog.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        !isActiveDialog() || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey
      ) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      } else if (event.key === "Tab") {
        const controls = tabStops(dialog);
        const currentIndex = controls.indexOf(document.activeElement as HTMLElement);
        const nextIndex = event.shiftKey
          ? (currentIndex <= 0 ? controls.length - 1 : currentIndex - 1)
          : (currentIndex + 1) % controls.length;
        event.preventDefault();
        (controls[nextIndex] ?? dialog).focus();
      }
    };
    const handleFocusIn = (event: FocusEvent) => {
      if (!isActiveDialog()) return;
      if (event.target instanceof HTMLElement && dialog.contains(event.target)) {
        lastFocused = event.target;
      } else {
        const target = lastFocused === dialog || tabStops(dialog).includes(lastFocused)
          ? lastFocused
          : dialog;
        target.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("focusin", handleFocusIn);
      const wasActive = isActiveDialog();
      openDialogs.splice(openDialogs.indexOf(record), 1);
      // If a parent closes before its child, carry the original trigger forward
      // so closing/unmounting both dialogs still has a valid restoration target.
      for (const remaining of openDialogs) {
        if (remaining.returnFocus && dialog.contains(remaining.returnFocus)) {
          remaining.returnFocus = record.returnFocus;
        }
      }
      const remainingDialog = openDialogs[openDialogs.length - 1]?.element;
      if (openDialogs.length === 0) document.body.style.overflow = originalBodyOverflow;
      if (wasActive) {
        const previouslyFocused = record.returnFocus;
        if (previouslyFocused?.isConnected && (!remainingDialog || remainingDialog.contains(previouslyFocused))) {
          previouslyFocused.focus({ preventScroll: true });
        } else {
          remainingDialog?.focus({ preventScroll: true });
        }
      }
    };
  }, [open, mounted, returnFocusRef]);

  useEffect(() => {
    const dialog = dialogRef.current;
    // A stage can replace the focused Cancel button with completion output.
    // Repair lost focus without stealing it during normal progress updates.
    if (open && mounted && dialog && openDialogs[openDialogs.length - 1]?.element === dialog &&
      !dialog.contains(document.activeElement)) {
      dialog.focus({ preventScroll: true });
    }
  }, [open, mounted, children, actions]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (dismissOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={`modal${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="modal__header">
          <h2 id={titleId}>{title}</h2>
          <button
            className="icon-button modal__close"
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
          >
            {closeContent ?? <MdClose aria-hidden="true" />}
          </button>
        </div>
        <div className="modal__content">{children}</div>
        {actions ? <div className="modal__footer">{actions}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
