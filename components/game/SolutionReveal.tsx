"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { RevealCard } from "@/components/ui/RevealCard";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Puzzle } from "@/types/puzzle";
import type { VoteValue } from "@/types/vote";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { getVoteTotals, getMyVote } from "@/lib/supabase/votes";
import { VoteButtons } from "@/components/community/VoteButtons";

export function SolutionReveal({
  supabase,
  puzzle,
  solved,
  subtitle,
}: {
  supabase: SupabaseClient<Database>;
  puzzle: Puzzle;
  solved: boolean;
  subtitle: string;
}) {
  // puzzle_votes/puzzle_vote_totals don't distinguish official from
  // community puzzles — this works for either, and now doubles as a
  // quality signal for official packs, which previously had no feedback
  // mechanism at all.
  const [voteState, setVoteState] = useState<{ score: number; myVote: VoteValue | null } | null>(
    null
  );
  const t = useTranslations("SolutionReveal");

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const userId = await ensureAnonymousSession(supabase);
      const [totals, myVote] = await Promise.all([
        getVoteTotals(supabase, [puzzle.id]),
        getMyVote(supabase, puzzle.id, userId),
      ]);
      if (cancelled) return;
      setVoteState({ score: totals.get(puzzle.id)?.score ?? 0, myVote });
    }

    load().catch(() => {
      // Rating is a bonus; the solution doesn't depend on it.
    });
    return () => {
      cancelled = true;
    };
  }, [supabase, puzzle.id]);

  return (
    <RevealCard label={t("caseClosed")} title={puzzle.title} subtitle={subtitle}>
      {/* In the flow above the text instead of on top of the title: on a
          phone it used to cover the words it was celebrating. Decorative,
          the subtitle already says how the case ended. */}
      <span
        aria-hidden="true"
        className={`answer-stamp mb-5 inline-block rounded-lg border-4 border-current px-3 py-0.5 font-display text-3xl uppercase tracking-[0.06em] [--stamp-rotate:-4deg] ${
          solved ? "text-paper" : "text-danger"
        }`}
      >
        {solved ? t("stampSolved") : t("stampUnsolved")}
      </span>
      <p className="text-lg leading-relaxed text-text-primary/90 sm:text-xl">{puzzle.solution}</p>
      {voteState && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t-2 border-dashed border-[#3a3a3a] pt-4">
          <p className="text-base font-bold text-text-primary">{t("ratePrompt")}</p>
          <VoteButtons puzzleId={puzzle.id} score={voteState.score} myVote={voteState.myVote} />
        </div>
      )}
    </RevealCard>
  );
}
