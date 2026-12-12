"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/**
 * True when the player asked their OS for less motion. The CSS animations in
 * globals.css already switch off through the same media query; this is for
 * the JS-driven ones (typewriter, flap board, count-up, shake), which CSS
 * can't reach. Server snapshot is `false`: server HTML never animates on its
 * own, so there's nothing to mismatch.
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false
  );
}

/** Same check for one-off calls inside effects/handlers. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(QUERY).matches;
}
