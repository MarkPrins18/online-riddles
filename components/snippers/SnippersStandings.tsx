"use client";

import { useTranslations } from "next-intl";
import type { Player } from "@/types/player";

/**
 * Everyone's coins and score. Coins are public: seeing who is rich tells
 * you who has been answering a lot — and so who holds useful fragments.
 */
export function SnippersStandings({ players, playerId }: { players: Player[]; playerId: string }) {
  const t = useTranslations("Snippers");
  const ranked = players.filter((p) => !p.is_spectator).sort((a, b) => b.score - a.score);

  return (
    <section data-snippers-players className="rounded-[10px] border-2 border-border bg-bg-secondary px-5 py-[18px]">
      <h2 className="mb-2.5 font-display text-xl uppercase text-text-primary">{t("standingsHeading")}</h2>
      <ul className="flex flex-col gap-1.5">
        {ranked.map((player) => (
          <li key={player.id} className="flex items-center justify-between gap-3 text-base">
            <span className={player.id === playerId ? "font-bold text-accent" : "text-text-primary"}>
              {player.name}
              {player.id === playerId && <span className="sr-only"> {t("standingsYou")}</span>}
            </span>
            <span className="flex items-center gap-3 tabular-nums">
              <span className="text-sm text-text-secondary">{t("standingsCoins", { count: player.coins })}</span>
              <span className="w-12 text-right font-bold text-text-primary">{player.score}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
