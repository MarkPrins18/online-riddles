"use client";

import { useEffect, useState } from "react";

const TICK_MS = 30;

/**
 * How many characters to add per tick so the whole text takes about
 * `msPerChar` per character, but never longer than `maxMs` in total — a long
 * solution should still finish in a few seconds, not drag on.
 */
export function charsPerTick(length: number, msPerChar: number, maxMs: number, tickMs = TICK_MS): number {
  const totalMs = Math.min(length * msPerChar, maxMs);
  const ticks = Math.max(1, Math.floor(totalMs / tickMs));
  return Math.max(1, Math.ceil(length / ticks));
}

/**
 * Reveals `text` a few characters at a time after `startDelayMs`. With
 * `skip` (e.g. prefers-reduced-motion) the full text shows at once. Remount
 * (via `key`) to restart it for a new text.
 */
export function useTypewriter(
  text: string,
  {
    startDelayMs = 0,
    msPerChar = 22,
    maxMs = 3500,
    skip = false,
  }: { startDelayMs?: number; msPerChar?: number; maxMs?: number; skip?: boolean } = {}
): { visibleText: string; isDone: boolean; finish: () => void } {
  const [count, setCount] = useState(0);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (skip || finished) return;
    const step = charsPerTick(text.length, msPerChar, maxMs);
    let interval: ReturnType<typeof setInterval> | undefined;
    let shown = 0;
    const start = setTimeout(() => {
      interval = setInterval(() => {
        shown = Math.min(text.length, shown + step);
        setCount(shown);
        if (shown >= text.length) clearInterval(interval);
      }, TICK_MS);
    }, startDelayMs);
    return () => {
      clearTimeout(start);
      if (interval) clearInterval(interval);
    };
  }, [text, startDelayMs, msPerChar, maxMs, skip, finished]);

  const isDone = skip || finished || count >= text.length;
  return {
    visibleText: isDone ? text : text.slice(0, count),
    isDone,
    finish: () => setFinished(true),
  };
}
