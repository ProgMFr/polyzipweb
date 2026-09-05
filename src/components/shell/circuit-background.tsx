"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { useTerminalStatusValue } from "@/context/terminal-status-context";

import styles from "./circuit-background.module.css";

function subscribeToVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function isPageHidden() {
  return document.visibilityState !== "visible";
}

function serverIsHidden() {
  return true;
}

/** One cached vector tile; idle pulses or an event-driven, bounded pointer light. */
export function CircuitBackground({ reduceMotion = false }: { reduceMotion?: boolean }) {
  const background = useRef<HTMLDivElement>(null);
  const hidden = useSyncExternalStore(subscribeToVisibility, isPageHidden, serverIsHidden);
  const { state } = useTerminalStatusValue();
  const paused = hidden || reduceMotion || state === "working";

  useEffect(() => {
    const node = background.current;
    if (!node || paused || typeof window.matchMedia !== "function") return;

    const capability = window.matchMedia(
      "(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference) and (update: fast)",
    );
    let attached = false;
    let frame = 0;
    let lastPaint = -Infinity;
    let x = 0;
    let y = 0;

    const reset = () => {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      lastPaint = -Infinity;
      node.removeAttribute("data-pointer-active");
    };
    const paint = (now: number) => {
      frame = 0;
      // At most one pending frame, capped at 30 paints/second; nothing runs at rest.
      if (now - lastPaint < 1000 / 30) {
        frame = window.requestAnimationFrame(paint);
        return;
      }
      lastPaint = now;
      node.style.setProperty("--pointer-x", `${Math.round(x - 152)}px`);
      node.style.setProperty("--pointer-y", `${Math.round(y - 152)}px`);
      node.setAttribute("data-pointer-active", "true");
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      x = Math.max(0, Math.min(window.innerWidth, event.clientX));
      y = Math.max(0, Math.min(window.innerHeight, event.clientY));
      if (!frame) frame = window.requestAnimationFrame(paint);
    };
    const leave = (event: PointerEvent) => {
      if (!event.relatedTarget) reset();
    };
    const detach = () => {
      if (attached) {
        document.removeEventListener("pointermove", move);
        document.removeEventListener("pointerout", leave);
        window.removeEventListener("blur", reset);
        attached = false;
      }
      reset();
    };
    const updateCapability = () => {
      if (!capability.matches) {
        detach();
      } else if (!attached) {
        document.addEventListener("pointermove", move, { passive: true });
        document.addEventListener("pointerout", leave, { passive: true });
        window.addEventListener("blur", reset);
        attached = true;
      }
    };

    updateCapability();
    capability.addEventListener("change", updateCapability);
    return () => {
      capability.removeEventListener("change", updateCapability);
      detach();
    };
  }, [paused]);

  return (
    <div ref={background} className={styles.background} aria-hidden="true" data-paused={paused}>
      <span className={styles.pulse} />
      <span className={styles.pulse} />
    </div>
  );
}
