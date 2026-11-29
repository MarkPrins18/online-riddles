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
import { useMediaQuery } from "@/lib/ui/useMediaQuery";
import { useTypewriter } from "@/lib/ui/useTypewriter";

// The card's redaction bar lifts off at ~680ms (see .redact-reveal in
// globals.css); the stamp lands right after it, and the solution starts
// typing once the stamp has settled.
const TYPEWRITER_START_MS = 1100;

export function SolutionReveal({
  supabase,
  puzzle,
  solverName,
}: {
  supabase: SupabaseClient<Database>;
  puzzle: Puzzle;
  solverName?: string;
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

    load();
    return () => {
      cancelled = true;
    };
  }, [supabase, puzzle.id]);

  return (
    <RevealCard
      label={t("caseClosed")}
      title={puzzle.title}
      subtitle={solverName ? t("solvedBy", { name: solverName }) : t("nobodySolved")}
    >
      <CaseStamp solved={Boolean(solverName)} label={solverName ? t("stampSolved") : t("stampUnsolved")} />
      <TypedSolution key={puzzle.id} text={puzzle.solution} skipLabel={t("showAll")} />
      {voteState && (
        <div className="mt-5 flex flex-col gap-3 border-t-2 border-dashed border-[#3a3a3a] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-base font-bold text-text-primary">{t("ratePrompt")}</p>
          <VoteButtons puzzleId={puzzle.id} score={voteState.score} myVote={voteState.myVote} />
        </div>
      )}
    </RevealCard>
  );
}

/**
 * Rubber stamp slammed onto the card, straddling the dashed line under the
 * header — on the right of the short "solved by" line, so it never covers
 * the title. Floated, so the solution text wraps around it. Cream for solved (the
 * "confirmed" color), red for unsolved (the "no / lost" color). Decorative —
 * the subtitle already says solved-by / nobody-solved in words.
 */
function CaseStamp({ solved, label }: { solved: boolean; label: string }) {
  return (
    <span
      aria-hidden="true"
      className={`case-stamp pointer-events-none float-right -mr-1 -mt-12 mb-2 ml-4 rounded-md border-[3px] px-3 py-1 font-display text-lg uppercase tracking-[0.06em] sm:-mt-14 sm:text-2xl ${
        solved ? "border-paper text-paper" : "border-danger text-danger"
      }`}
    >
      {label}
    </span>
  );
}

/**
 * The solution typed out letter by letter. The full text is always in the
 * DOM for screen readers (sr-only), and the not-yet-typed rest is laid out
 * invisibly so the card doesn't grow line by line while it types.
 */
function TypedSolution({ text, skipLabel }: { text: string; skipLabel: string }) {
  const reduceMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const { visibleText, isDone, finish } = useTypewriter(text, {
    startDelayMs: TYPEWRITER_START_MS,
    skip: reduceMotion,
  });

  return (
    <div>
      <p className="text-lg leading-relaxed text-text-primary/90">
        <span className="sr-only">{text}</span>
        <span aria-hidden="true">
          {visibleText}
          {!isDone && <span className="typewriter-caret">▌</span>}
          <span className="invisible">{text.slice(visibleText.length)}</span>
        </span>
      </p>
      {!isDone && (
        <button
          type="button"
          onClick={finish}
          className="mt-2 cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-text-primary"
        >
          {skipLabel}
        </button>
      )}
    </div>
  );
}
