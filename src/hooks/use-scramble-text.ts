"use client";

import { useCallback, useEffect, useRef } from "react";

const DURATION_MS = 540;
const FRAME_MS = 1000 / 24;
const GLYPHS = "01ABCDEF#*+-/";

/** Shared hover-only text scrambling with no idle loop or React frame renders. */
export function useScrambleText(label: string, reduceMotion: boolean) {
  const outputRef = useRef<HTMLSpanElement>(null);
  const frame = useRef<number | null>(null);
  const motionQuery = useRef<MediaQueryList | null>(null);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (outputRef.current) {
      outputRef.current.textContent = label;
      delete outputRef.current.dataset.scrambling;
    }
  }, [label]);

  const start = useCallback(() => {
    if (reduceMotion || motionQuery.current?.matches || document.hidden || frame.current !== null) return;
    const characters = typeof Intl.Segmenter === "function"
      ? Array.from(
          new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(label),
          ({ segment }) => segment,
        )
      : Array.from(label);
    const started = performance.now();
    let lastPaint = -Infinity;
    const tick = (now: number) => {
      if (!outputRef.current || document.hidden || motionQuery.current?.matches) {
        stop();
        return;
      }
      const elapsed = now - started;
      if (elapsed >= DURATION_MS) {
        stop();
        return;
      }
      if (now - lastPaint >= FRAME_MS) {
        const revealed = Math.floor((elapsed / DURATION_MS) * characters.length);
        outputRef.current.textContent = characters.map((character, index) => (
          index < revealed || /\s/u.test(character)
            ? character
            : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
        )).join("");
        outputRef.current.dataset.scrambling = "true";
        lastPaint = now;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, [label, reduceMotion, stop]);

  useEffect(() => {
    motionQuery.current = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : null;
    const query = motionQuery.current;
    const onMotionChange = () => { if (query?.matches) stop(); };
    const onVisibilityChange = () => { if (document.hidden) stop(); };
    query?.addEventListener("change", onMotionChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    stop();
    return () => {
      stop();
      query?.removeEventListener("change", onMotionChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [reduceMotion, stop]);

  return { outputRef, start, stop } as const;
}
