"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Question, QuestionAnswer } from "@/types/question";
import { answerQuestion, answerQuestionCustom, markBestQuestion, unmarkBestQuestion } from "@/lib/supabase/questions";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";

type FixedAnswer = "yes" | "no" | "irrelevant";

function useAnswerLabel() {
  const t = useTranslations("QuestionCard");
  return (answer: QuestionAnswer | null) =>
    answer === "yes" ? t("answerYes") : answer === "no" ? t("answerNo") : answer === "irrelevant" ? t("answerIrrelevant") : t("answerCustomShort");
}

// Ja = confirmed (cream), Nee = red, doesn't matter = a quiet outline. The
// word is always there; color only backs it up.
function AnswerBadge({ answer, stamp }: { answer: FixedAnswer; stamp: boolean }) {
  const label = useAnswerLabel();
  const styles: Record<FixedAnswer, string> = {
    yes: "bg-paper px-2.5 py-[3px] text-ink",
    no: "bg-danger px-2.5 py-[3px] text-ink",
    irrelevant: "border-2 border-[#5a5a5a] px-2 py-px text-text-secondary",
  };
  return (
    <span className={`shrink-0 font-display text-[15px] uppercase tracking-[0.04em] ${styles[answer]} ${stamp ? "answer-stamp [--stamp-rotate:0deg]" : ""}`}>
      {label(answer)}
    </span>
  );
}

/**
 * One question in the interrogation. The narrator answers it here, can star it
 * as a great question, and can correct a slip afterwards. A corrected answer
 * says so out loud, because the group may have been reasoning from the old one.
 */
export function QuestionCard({
  supabase,
  roomId,
  round,
  question,
  narrating,
  coinsMode = false,
  onAnswered,
}: {
  supabase: SupabaseClient<Database>;
  roomId: string;
  round: number;
  question: Question;
  narrating: boolean;
  /** Offers the narrator "yes, already known": a yes that keeps the asker's coin spent. */
  coinsMode?: boolean;
  /** The saved row, a moment before it arrives over the live connection. */
  onAnswered?: (question: Question) => void;
}) {
  const [customDraft, setCustomDraft] = useState("");
  const [isWritingCustom, setIsWritingCustom] = useState(false);
  const [isCorrecting, setIsCorrecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("QuestionCard");
  const label = useAnswerLabel();

  const isAnswered = question.answer !== null;
  // Only an answer that arrives while you're watching gets stamped on.
  const [answeredAtMount] = useState(isAnswered);
  const showControls = narrating && (!isAnswered || isCorrecting);

  async function save(action: () => Promise<unknown>) {
    setIsSaving(true);
    setError(null);
    try {
      const saved = await action();
      if (saved) onAnswered?.(saved as Question);
      setIsCorrecting(false);
      setIsWritingCustom(false);
      setCustomDraft("");
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
    } finally {
      setIsSaving(false);
    }
  }
  const answer = (value: FixedAnswer, refundBlocked = false) =>
    save(() => answerQuestion(supabase, question.id, value, { refundBlocked }));

  return (
    <div
      className="w-full border-b border-dashed border-[#3a3a3a] py-3 text-text-primary last:border-b-0"
      style={{ animation: "reveal-in 180ms ease-out" }}
    >
      <div className="flex items-start gap-3">
        <p className={`min-w-0 flex-1 text-base leading-snug ${question.answer === "irrelevant" ? "text-text-secondary" : ""}`}>
          {question.text} <span className="text-[13px] text-[#a39b8b]">{question.player_name}</span>
        </p>
        {narrating && isAnswered ? (
          <button
            type="button"
            onClick={() =>
              save(() =>
                question.is_best_question
                  ? unmarkBestQuestion(supabase, question.id)
                  : markBestQuestion(supabase, roomId, round, question.id)
              )
            }
            aria-pressed={question.is_best_question}
            aria-label={question.is_best_question ? t("bestQuestionToggleOn") : t("bestQuestionToggleOff")}
            className={`-my-2 flex h-11 w-9 shrink-0 cursor-pointer items-center justify-center text-xl leading-none hover:text-accent ${
              question.is_best_question ? "text-text-primary" : "text-text-secondary/60"
            }`}
          >
            {question.is_best_question ? "★" : "☆"}
          </button>
        ) : (
          question.is_best_question && (
            <span role="img" aria-label={t("bestQuestionAriaLabel")} className="shrink-0 text-lg leading-none">★</span>
          )
        )}
        {question.answer === "yes" && question.refund_blocked && (
          <span className="shrink-0 text-[13px] text-text-secondary">{t("alreadyKnown")}</span>
        )}
        {isAnswered && question.answer !== "custom" && (
          <AnswerBadge key={question.answer} answer={question.answer as FixedAnswer} stamp={!answeredAtMount || !!question.corrected_at} />
        )}
        {!isAnswered && !narrating && (
          <span className="shrink-0 border-2 border-dashed border-[#5a5a5a] px-2 py-px font-display text-[15px] text-text-secondary">
            <span aria-hidden="true">?</span>
            <span className="sr-only">{t("waiting")}</span>
          </span>
        )}
      </div>

      {question.answer === "custom" && (
        <p className="mt-2 border-l-4 border-text-primary pl-3 text-base font-medium leading-snug">{question.custom_response}</p>
      )}
      {question.corrected_from && question.corrected_from !== question.answer && (
        <p className="mt-1.5 text-sm font-bold text-text-secondary">{t("corrected", { from: label(question.corrected_from) })}</p>
      )}

      {showControls && (
        <div className="mt-3 flex flex-col gap-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <Button className="min-h-12 text-xl" variant="fact" disabled={isSaving} onClick={() => answer("yes")}>{t("quickYes")}</Button>
            <Button className="min-h-12 text-xl" variant="danger" disabled={isSaving} onClick={() => answer("no")}>{t("quickNo")}</Button>
            <Button className="min-h-11" variant="secondary" disabled={isSaving} onClick={() => answer("irrelevant")}>{t("quickIrrelevant")}</Button>
            <Button className="min-h-11" variant="secondary" aria-expanded={isWritingCustom} onClick={() => setIsWritingCustom((v) => !v)}>
              {t("customAnswer")}
            </Button>
            {coinsMode && (
              <Button className="col-span-2 min-h-11" variant="secondary" disabled={isSaving} onClick={() => answer("yes", true)} title={t("quickYesKnownHint")}>
                {t("quickYesKnown")}
              </Button>
            )}
          </div>
          {isWritingCustom && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (customDraft.trim()) save(() => answerQuestionCustom(supabase, question.id, customDraft.trim()));
              }}
              className="flex gap-2"
            >
              <input
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                placeholder={t("customPlaceholder")}
                aria-label={t("customAriaLabel")}
                maxLength={200}
                autoFocus
                className="min-w-0 flex-1 rounded-lg border-2 border-border bg-bg-primary px-3 py-2 text-base text-text-primary placeholder:text-text-secondary/70 focus:border-accent"
              />
              <Button type="submit" disabled={isSaving || !customDraft.trim()}>{t("submit")}</Button>
            </form>
          )}
        </div>
      )}
      {narrating && isAnswered && (
        <button
          type="button"
          onClick={() => setIsCorrecting((v) => !v)}
          className="mt-1 min-h-9 cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-text-primary"
        >
          {isCorrecting ? t("keepAnswer") : t("changeAnswer")}
        </button>
      )}
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}
