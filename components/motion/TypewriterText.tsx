"use client";

import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/a11y/usePrefersReducedMotion";

// Long scenarios type faster, so nobody waits more than a few seconds.
const MAX_DURATION_MS = 3800;
const MAX_CHAR_MS = 32;

/**
 * Types `text` out character by character with a blinking caret, as if it's
 * coming off a typewriter. Clicking (or pressing a key on) the text skips to
 * the end, so a fast reader is never held up. Screen readers get the full
 * text straight away; the typing itself is aria-hidden.
 *
 * `animate` is read once, at mount: pass false to show the text instantly
 * (e.g. the case was already typed once this round).
 */
export function TypewriterText({
  text,
  animate = true,
  startDelayMs = 0,
  onDone,
  className = "",
}: {
  text: string;
  animate?: boolean;
  startDelayMs?: number;
  onDone?: () => void;
  className?: string;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [shouldAnimate] = useState(animate);
  const [skipped, setSkipped] = useState(false);
  const [count, setCount] = useState(0);
  const typing = shouldAnimate && !reducedMotion && !skipped;
  const shown = typing ? Math.min(count, text.length) : text.length;
  const done = shown >= text.length;

  useEffect(() => {
    if (!typing) return;
    const perChar = Math.min(MAX_CHAR_MS, MAX_DURATION_MS / Math.max(1, text.length));
    let frame = 0;
    let start: number | null = null;
    const step = (ts: number) => {
      if (start === null) start = ts + startDelayMs;
      const next = Math.max(0, Math.floor((ts - start) / perChar));
      setCount(next);
      if (next < text.length) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [typing, text, startDelayMs]);

  useEffect(() => {
    if (done) onDone?.();
    // onDone is a callback prop; only the transition to done matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  return (
    <span className={className}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" onClick={() => setSkipped(true)} className={done ? undefined : "cursor-pointer"}>
        {text.slice(0, shown)}
        {!done && <span className="typewriter-caret" />}
        {/* The untyped rest is laid out but invisible, so the block has its
            final height from the start and nothing below it jumps. */}
        {!done && <span className="opacity-0">{text.slice(shown)}</span>}
      </span>
    </span>
  );
}
