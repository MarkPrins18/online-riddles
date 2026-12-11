"use client";

import { useTranslations } from "next-intl";
import type { Player } from "@/types/player";
import type { SnipperAttempt } from "@/types/snippers";
import { SNIPPERS_FRAGMENT_COUNT } from "@/lib/game/snippers";

/**
 * Who tried to solve and how close they got. Public, so a "5 of 6" from
 * someone else is a warning that the round may end any moment.
 */
export function SnippersAttempts({ attempts, players }: { attempts: SnipperAttempt[]; players: Player[] }) {
  const t = useTranslations("Snippers");
  if (attempts.length === 0) return null;

  return (
    <section aria-labelledby="snippers-attempts-heading" aria-live="polite">
      <h2 id="snippers-attempts-heading" className="mb-1.5 font-display text-lg uppercase text-text-primary">
        {t("attemptsHeading")}
      </h2>
      <ul className="flex flex-col gap-1 text-sm">
        {[...attempts].reverse().map((attempt) => (
          <li key={attempt.id} className="flex justify-between gap-3">
            <span className="text-text-primary">{players.find((p) => p.id === attempt.player_id)?.name ?? "?"}</span>
            <span className={attempt.correct_count === SNIPPERS_FRAGMENT_COUNT ? "font-bold text-accent" : "text-text-secondary"}>
              {t("attemptScore", { count: attempt.correct_count, total: SNIPPERS_FRAGMENT_COUNT })}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
