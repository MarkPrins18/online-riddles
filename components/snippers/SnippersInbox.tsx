"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Question } from "@/types/question";
import { answerSnippersQuestion, type SnippersAnswer } from "@/lib/supabase/snippers";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";

/**
 * Questions put to me that I still have to answer — from my own fragments
 * only. Answering pays me the asker's coin (see snippers_settle_question_coin).
 */
export function SnippersInbox({
  supabase,
  questions,
}: {
  supabase: SupabaseClient<Database>;
  /** Unanswered questions whose target is me. */
  questions: Question[];
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("Snippers");

  if (questions.length === 0) return null;

  async function answer(question: Question, value: SnippersAnswer) {
    setBusyId(question.id);
    setError(null);
    try {
      await answerSnippersQuestion(supabase, question.id, value);
    } catch (err) {
      setError(getErrorMessage(err, t("answerError")));
    }
    setBusyId(null);
  }

  return (
    <section
      aria-labelledby="snippers-inbox-heading"
      className="rounded-[10px] border-[3px] border-accent bg-bg-secondary px-5 py-4"
    >
      <h2 id="snippers-inbox-heading" className="font-display text-xl uppercase text-accent">
        {t("inboxHeading", { count: questions.length })}
      </h2>
      <p className="mt-1 text-sm text-text-secondary">{t("inboxHint")}</p>
      <ul className="mt-3 flex flex-col gap-3">
        {questions.map((question) => (
          <li key={question.id} className="flex flex-col gap-2">
            <p className="text-base text-text-primary">
              {question.is_whisper && <span className="mr-1.5 text-[13px] font-bold text-accent">{t("logWhisperTag")}</span>}
              {question.text} <span className="text-[13px] text-[#8c8578]">— {question.player_name}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="fact" disabled={busyId === question.id} onClick={() => answer(question, "yes")}>
                {t("answerYes")}
              </Button>
              <Button variant="danger" disabled={busyId === question.id} onClick={() => answer(question, "no")}>
                {t("answerNo")}
              </Button>
              <Button variant="secondary" disabled={busyId === question.id} onClick={() => answer(question, "not_mine")}>
                {t("answerNotMine")}
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
