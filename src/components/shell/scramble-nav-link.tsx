"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useScrambleText } from "@/hooks/use-scramble-text";

interface ScrambleNavLinkProps {
  href: string;
  label: string;
  active: boolean;
  reduceMotion: boolean;
}

/** Event-driven text only: no dependencies, idle loop, or React frame renders. */
export function ScrambleNavLink({ href, label, active, reduceMotion }: ScrambleNavLinkProps) {
  const { outputRef, start, stop } = useScrambleText(label, reduceMotion);

  useEffect(() => stop(), [active, stop]);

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
        <span ref={outputRef} className="scramble-label__output">{label}</span>
      </span>
      <span aria-hidden="true">]</span>
    </Link>
  );
}
