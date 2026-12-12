"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import type { Question } from "@/types/question";
import type { SnipperCardPlay, SnipperLieFlag } from "@/types/snippers";
import { flagSnippersLie } from "@/lib/supabase/snippers";
import { isFlaggableAnswer, lieFlagsNeeded } from "@/lib/game/snippers";
import { getErrorMessage } from "@/lib/errors";
import { SnippersAnswerBadge } from "./SnippersAnswerBadge";

/**
 * Every question of the round as "asker → target: question — answer". It
 * is public on purpose: you can listen in on what others learn. After the
 * reveal it doubles as the lie check — anyone can flag an answer that
 * contradicts the fragments, and a majority makes it stick (−50 points).
 * 🤫 whispers are the exception: until the reveal, only asker and target
 * can read them (the database hides the row); everyone else sees a locked
 * line built from the public card play.
 */
export function SnippersLog({
  supabase,
  questions,
  players,
  playerId,
  isRevealed,
  canFlag,
  flags,
  plays,
}: {
  supabase: SupabaseClient<Database>;
  questions: Question[];
  players: Player[];
  playerId: string;
  isRevealed: boolean;
  /** False for spectators: they don't vote. */
  canFlag: boolean;
  flags: SnipperLieFlag[];
  plays: SnipperCardPlay[];
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("Snippers");

  const nameOf = (id: string | null) => players.find((p) => p.id === id)?.name ?? "?";
  const needed = lieFlagsNeeded(players.filter((p) => !p.is_spectator).length);
  type Row = { kind: "question"; question: Question; at: string } | { kind: "whisper"; play: SnipperCardPlay; at: string };
  const visibleIds = new Set(questions.map((q) => q.id));
  const ordered: Row[] = [
    ...questions.map((question): Row => ({ kind: "question", question, at: question.created_at })),
    ...plays
      .filter((p) => p.card === "whisper" && p.question_id !== null && !visibleIds.has(p.question_id))
      .map((play): Row => ({ kind: "whisper", play, at: play.created_at })),
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .reverse();

  async function handleFlag(question: Question) {
    setBusyId(question.id);
    setError(null);
    try {
      await flagSnippersLie(supabase, question.id, playerId);
    } catch (err) {
      setError(getErrorMessage(err, t("flagError")));
    }
    setBusyId(null);
  }

  if (ordered.length === 0) {
    return <p className="py-2 text-sm text-text-secondary">{t("logEmpty")}</p>;
  }

  return (
    <div>
      {isRevealed && <p className="mb-2 text-sm text-text-secondary">{t("flagIntro", { needed })}</p>}
      <ul className="flex flex-col">
        {ordered.map((row) => {
          if (row.kind === "whisper") {
            return (
              <li key={row.play.id} className="flex flex-col gap-1.5 border-b border-dashed border-[#3a3a3a] py-2.5 last:border-b-0">
                <p className="text-[13px] font-bold text-text-secondary">
                  {t("logRoute", { asker: nameOf(row.play.player_id), target: nameOf(row.play.target_player_id) })}
                </p>
                <p className="text-base italic text-text-secondary">{t("logWhisperHidden")}</p>
              </li>
            );
          }
          const question = row.question;
          const questionFlags = flags.filter((f) => f.question_id === question.id);
          const iFlagged = questionFlags.some((f) => f.voter_id === playerId);
          const showFlag =
            isRevealed &&
            canFlag &&
            isFlaggableAnswer(question) &&
            question.target_player_id !== playerId &&
            !question.lie_confirmed;

          return (
            <li key={question.id} className="flex flex-col gap-1.5 border-b border-dashed border-[#3a3a3a] py-2.5 last:border-b-0">
              <p className="text-[13px] font-bold text-text-secondary">
                {t("logRoute", { asker: question.player_name, target: nameOf(question.target_player_id) })}
                {question.is_whisper && <span className="ml-1.5 text-accent">{t("logWhisperTag")}</span>}
              </p>
              <div className="flex items-start justify-between gap-3">
                <p className="text-base text-text-primary">{question.text}</p>
                <div className="flex shrink-0 items-center gap-2">
                  {question.lie_confirmed && (
                    <span className="-rotate-3 border-2 border-danger px-1.5 font-display text-[15px] uppercase tracking-[0.06em] text-danger">
                      {t("lieStamp")}
                    </span>
                  )}
                  <SnippersAnswerBadge answer={question.answer} />
                </div>
              </div>
              {isRevealed && (showFlag || questionFlags.length > 0) && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {showFlag && (
                    <button
                      type="button"
                      onClick={() => handleFlag(question)}
                      disabled={iFlagged || busyId === question.id}
                      aria-pressed={iFlagged}
                      className="cursor-pointer rounded-md border-2 border-danger px-2.5 py-0.5 text-sm font-bold text-danger hover:bg-danger hover:text-ink disabled:cursor-default disabled:bg-danger disabled:text-ink"
                    >
                      {iFlagged ? t("flagged") : t("flag")}
                    </button>
                  )}
                  {questionFlags.length > 0 && !question.lie_confirmed && (
                    <span className="text-sm text-text-secondary">
                      {t("flagCount", { count: questionFlags.length, needed })}
                    </span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
