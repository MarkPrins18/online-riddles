"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { prefersReducedMotion } from "@/lib/a11y/usePrefersReducedMotion";

/** Shared, visible to every player — this is team-wide stakes, not a secret. */
export function TeamLivesDisplay({
  remaining,
  total,
}: {
  remaining: number;
  total: number;
}) {
  const hearts = Array.from({ length: total }, (_, i) => i < remaining);
  const t = useTranslations("TeamLivesDisplay");
  const heartRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const previousRef = useRef(remaining);

  // A life lost: the diamond that just emptied bursts, and the whole screen
  // takes a short hit. Web Animations, not state, so nothing re-renders
  // and the first render (page load) never plays it.
  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = remaining;
    if (remaining >= previous || prefersReducedMotion()) return;

    for (let i = remaining; i < previous; i++) {
      heartRefs.current[i]?.animate(
        [
          // Individual `scale`, not `transform`: Tailwind's rotate-45 lives
          // in the separate `rotate` property and must stay untouched.
          { scale: "1", backgroundColor: "var(--danger)" },
          { scale: "1.9", backgroundColor: "var(--danger)", opacity: 0.9, offset: 0.35 },
          { scale: "0.4", opacity: 0, offset: 0.7 },
          { scale: "1", opacity: 1 },
        ],
        { duration: 700, easing: "cubic-bezier(0.2, 0.9, 0.3, 1)" }
      );
    }
    document.body.animate(
      [
        { transform: "translate(0, 0)" },
        { transform: "translate(-8px, 3px)" },
        { transform: "translate(7px, -4px)" },
        { transform: "translate(-5px, -2px)" },
        { transform: "translate(4px, 3px)" },
        { transform: "translate(0, 0)" },
      ],
      { duration: 420, easing: "ease-out" }
    );
  }, [remaining]);

  return (
    <span
      className="inline-flex items-center gap-1.5 text-sm font-bold text-[#cfc7b5]"
      aria-label={t("ariaLabel", { remaining, total })}
    >
      {hearts.map((filled, i) => (
        <span
          key={i}
          ref={(el) => {
            heartRefs.current[i] = el;
          }}
          aria-hidden="true"
          className={`h-4 w-4 rotate-45 ${filled ? "bg-danger" : "border-2 border-[#5a5a5a]"}`}
        />
      ))}
      <span aria-hidden="true" className="ml-1.5">
        {t("label", { remaining, total })}
      </span>
    </span>
  );
}
