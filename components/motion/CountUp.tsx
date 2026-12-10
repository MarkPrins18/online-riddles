"use client";

import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "@/lib/a11y/usePrefersReducedMotion";

/** A number that counts up from 0 to `value` (ease-out), once, on mount. */
export function CountUp({
  value,
  durationMs = 1100,
  delayMs = 0,
}: {
  value: number;
  durationMs?: number;
  delayMs?: number;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [current, setCurrent] = useState(0);

  useEffect(() => {
    if (reducedMotion) return;
    let frame = 0;
    let start: number | null = null;
    const step = (ts: number) => {
      if (start === null) start = ts + delayMs;
      const progress = Math.min(1, Math.max(0, (ts - start) / durationMs));
      const eased = 1 - Math.pow(1 - progress, 3);
      setCurrent(Math.round(value * eased));
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs, delayMs, reducedMotion]);

  return <>{reducedMotion ? value : current}</>;
}
