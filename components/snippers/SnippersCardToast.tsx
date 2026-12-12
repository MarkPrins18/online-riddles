"use client";

import { useTranslations } from "next-intl";
import type { Player } from "@/types/player";
import type { LiveCardPlay } from "@/lib/game/useSnippersData";
import { SNIPPER_CARD_EMOJI } from "@/lib/game/snippersCards";

/** How long the announcement stays up (matches the .snippers-chaos animation). */
export const CARD_TOAST_MS = 3200;

/**
 * The big shout when someone plays a chaos card: "SANNE FREEZES DAAN! 🧊".
 * Everyone sees it; the victim of a burglary gets their own version.
 */
export function SnippersCardToast({
  live,
  players,
  playerId,
  now,
}: {
  live: LiveCardPlay | null;
  players: Player[];
  playerId: string;
  now: number;
}) {
  const t = useTranslations("Snippers");
  const visible = live !== null && now - live.seenAt < CARD_TOAST_MS;
  const play = live?.play;

  let text = "";
  let sub = "";
  if (visible && play) {
    const actor = play.player_id === playerId ? t("toastYou") : (players.find((p) => p.id === play.player_id)?.name ?? "?");
    const target =
      play.target_player_id === playerId
        ? t("toastYouObject")
        : (players.find((p) => p.id === play.target_player_id)?.name ?? "?");
    if (play.card === "burglary" && play.target_player_id === playerId) {
      text = t("toastBurgledYou");
      sub = t("toastBurgledYouSub", { name: actor });
    } else {
      text = t(`toast_${play.card}`, { actor, target });
    }
    if (play.was_free) sub = sub ? `${sub} · ${t("toastFree")}` : t("toastFree");
  }

  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 top-[18vh] z-[90] flex justify-center px-4">
      {visible && play && (
        <div
          key={play.id}
          className="snippers-chaos max-w-[640px] rounded-[14px] border-4 border-ink bg-accent px-6 py-4 text-center text-ink shadow-[0_10px_0_rgba(0,0,0,0.45)]"
        >
          <p className="font-display text-[30px] uppercase leading-[1.05] sm:text-[44px]">
            {text} <span aria-hidden="true">{SNIPPER_CARD_EMOJI[play.card]}</span>
          </p>
          {sub && <p className="mt-1 text-sm font-extrabold uppercase tracking-[0.08em]">{sub}</p>}
        </div>
      )}
    </div>
  );
}
