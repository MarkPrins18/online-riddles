"use client";

import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/a11y/usePrefersReducedMotion";

const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SCRAMBLE_MS = 55;
const LOCK_EVERY_MS = 140;

/**
 * Text that rattles into place like an old station departure board: each
 * character flips through random glyphs, then locks, left to right. The
 * real text is what the server renders and what screen readers get; the
 * rattle is a client-only overlay of the same width (monospaced-ish font
 * assumed by the caller).
 */
export function SplitFlapText({ text }: { text: string }) {
  const reducedMotion = usePrefersReducedMotion();
  const [elapsed, setElapsed] = useState<number | null>(null);
  const totalMs = text.length * LOCK_EVERY_MS + 200;

  useEffect(() => {
    if (reducedMotion) return;
    let frame = 0;
    let start: number | null = null;
    const step = (ts: number) => {
      if (start === null) start = ts;
      const ms = ts - start;
      setElapsed(ms);
      if (ms < totalMs) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion, totalMs]);

  const rattling = elapsed !== null && elapsed < totalMs && !reducedMotion;
  const tick = elapsed === null ? 0 : Math.floor(elapsed / SCRAMBLE_MS);

  return (
    <span>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.split("").map((char, i) => {
          const locked = !rattling || (elapsed ?? 0) >= 200 + i * LOCK_EVERY_MS;
          const shown = locked ? char : GLYPHS[(tick * 7 + i * 13) % GLYPHS.length];
          return (
            <span
              key={locked ? `${i}-locked` : i}
              className={locked && rattling ? "flap-char" : "inline-block"}
            >
              {shown}
            </span>
          );
        })}
      </span>
    </span>
  );
}
