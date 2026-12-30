"use client";

import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import type { GameState } from "@/lib/game/reducer";
import { useSnippersData } from "@/lib/game/useSnippersData";
import { SnippersLog } from "./SnippersLog";
import { SnippersRevealFragments } from "./SnippersRevealFragments";

/** After a Snippers round: who held what, and which answers were lies. Shown under the shared reveal. */
export function SnippersAftermath({
  supabase,
  state,
  playerId,
  locale,
}: {
  supabase: Client;
  state: GameState;
  playerId: string;
  locale: string;
}) {
  const t = useTranslations("Snippers");
  const room = state.room!;
  const snippers = useSnippersData(supabase, room, locale, playerId);
  const me = state.players.find((p) => p.id === playerId);
  const questions = state.questions.filter((q) => q.round === room.round);

  return (
    <>
      <SnippersRevealFragments fragments={snippers.fragments} players={state.players} />
      <section className="rounded-[10px] border-2 border-border bg-bg-secondary px-5 pb-2 pt-5">
        <h2 className="mb-3 font-display text-[22px] uppercase">{t("logHeading", { count: questions.length })}</h2>
        <SnippersLog
          supabase={supabase}
          questions={questions}
          players={state.players}
          playerId={playerId}
          isRevealed
          canFlag={!!me && !me.is_spectator}
          flags={snippers.flags}
          plays={snippers.plays}
        />
      </section>
    </>
  );
}
