"use client";

import { useTranslations } from "next-intl";
import type { Player } from "@/types/player";
import type { SnipperFragment } from "@/types/snippers";

/**
 * My secret fragments this round, as torn-off strips of cream paper (cream:
 * these are confirmed facts). Numbered, because the solve screen asks for
 * fragment 1 to 6 in story order. A fragment seen through a 🕵️ burglary
 * is listed too, marked with whose it was: I can use it, but I can't
 * answer questions about it.
 */
export function SnippersHand({
  fragments,
  loaded,
  playerId,
  players,
}: {
  fragments: SnipperFragment[];
  loaded: boolean;
  playerId: string;
  players: Player[];
}) {
  const t = useTranslations("Snippers");
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "?";

  return (
    <section aria-labelledby="snippers-hand-heading" data-snippers-hand>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <h2 id="snippers-hand-heading" className="font-display text-xl uppercase text-text-primary">
          {t("handHeading")}
        </h2>
        <p className="text-sm text-text-secondary">{t("handSecret")}</p>
      </div>
      {!loaded ? (
        <p className="text-sm text-text-secondary">{t("handLoading")}</p>
      ) : fragments.length === 0 ? (
        <p className="text-sm text-text-secondary">{t("handEmpty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {fragments.map((fragment, index) => {
            const stolen = fragment.holder_id !== playerId;
            return (
              <li
                key={fragment.pos}
                className={`flex gap-3 rounded-sm px-4 py-3 text-ink shadow-[0_2px_0_rgba(0,0,0,0.35)] ${
                  stolen ? "border-2 border-dashed border-ink/50 bg-paper/80" : "bg-paper"
                }`}
                style={{ transform: `rotate(${index % 2 === 0 ? -0.4 : 0.5}deg)` }}
              >
                <span className="shrink-0 font-display text-lg leading-6">#{fragment.pos}</span>
                <span className="text-base font-medium leading-6">
                  {stolen && (
                    <span className="mr-1.5 text-[13px] font-extrabold uppercase tracking-[0.06em]">
                      {t("handStolen", { name: nameOf(fragment.holder_id) })}
                    </span>
                  )}
                  {fragment.fragment_text}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
