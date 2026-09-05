"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";

const DURATION_MS = 540;
const FRAME_MS = 1000 / 24;
const GLYPHS = "01ABCDEF#*+-/";

interface ScrambleNavLinkProps {
  href: string;
  label: string;
  active: boolean;
  reduceMotion: boolean;
}

/** Event-driven text only: no dependencies, idle loop, or React frame renders. */
export function ScrambleNavLink({ href, label, active, reduceMotion }: ScrambleNavLinkProps) {
  const output = useRef<HTMLSpanElement>(null);
  const frame = useRef<number | null>(null);
  const motionQuery = useRef<MediaQueryList | null>(null);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (output.current) {
      output.current.textContent = label;
      delete output.current.dataset.scrambling;
    }
  }, [label]);

  const start = useCallback(() => {
    if (reduceMotion || motionQuery.current?.matches || document.hidden || frame.current !== null) return;
    const characters = typeof Intl.Segmenter === "function"
      ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(label), ({ segment }) => segment)
      : Array.from(label);
    const started = performance.now();
    let lastPaint = -Infinity;
    const tick = (now: number) => {
      if (!output.current || document.hidden || motionQuery.current?.matches) { stop(); return; }
      const elapsed = now - started;
      if (elapsed >= DURATION_MS) { stop(); return; }
      if (now - lastPaint >= FRAME_MS) {
        const revealed = Math.floor((elapsed / DURATION_MS) * characters.length);
        output.current.textContent = characters.map((character, index) => (
          index < revealed || /\s/u.test(character)
            ? character
            : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]
        )).join("");
        output.current.dataset.scrambling = "true";
        lastPaint = now;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
  }, [label, reduceMotion, stop]);

  useEffect(() => {
    motionQuery.current = typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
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
  }, [active, reduceMotion, stop]);

  return (
    <Link
      href={href}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") start(); }}
      onPointerLeave={stop}
    >
      <span aria-hidden="true">[</span>
      <span className="scramble-label" aria-hidden="true">
        <span className="scramble-label__measure">{label}</span>
        <span ref={output} className="scramble-label__output">{label}</span>
      </span>
      <span aria-hidden="true">]</span>
    </Link>
  );
}
