"use client";

import { useTranslations } from "next-intl";
import type { QuestionAnswer } from "@/types/question";

// Same paperback labels as the classic QuestionCard: cream yes, red no,
// grey outline for the "no information" answers. The word always carries
// the meaning, never the color alone.
export function SnippersAnswerBadge({ answer }: { answer: QuestionAnswer | null }) {
  const t = useTranslations("Snippers");
  const base = "shrink-0 font-display text-[15px] uppercase tracking-[0.04em]";

  if (answer === "yes") return <span className={`${base} bg-paper px-2.5 py-[3px] text-ink`}>{t("answerYes")}</span>;
  if (answer === "no") return <span className={`${base} bg-danger px-2.5 py-[3px] text-ink`}>{t("answerNo")}</span>;
  if (answer === "not_mine" || answer === "expired") {
    return (
      <span className={`${base} border-2 border-[#5a5a5a] px-2 py-px text-text-secondary`}>
        {answer === "not_mine" ? t("answerNotMine") : t("answerExpired")}
      </span>
    );
  }
  return (
    <span className={`${base} border-2 border-dashed border-[#5a5a5a] px-2 py-px text-text-secondary`} aria-label={t("answerPending")}>
      ?
    </span>
  );
}
