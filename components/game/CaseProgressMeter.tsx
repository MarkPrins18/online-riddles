import { useTranslations } from "next-intl";
import type { CaseProgress } from "@/types/case";
import type { Question } from "@/types/question";

/**
 * "What we know": the key facts the narrator ticked off, and every question
 * that got a yes. How many key facts there are is no secret, what they say is,
 * so the group can feel how close it is without being told where to look.
 */
export function CaseProgressMeter({
  progress,
  questions,
  onPin,
}: {
  progress: CaseProgress | null;
  questions: Question[];
  onPin?: (questionId: string) => void;
}) {
  const t = useTranslations("Progress");
  const found = progress?.facts.filter((f) => f.found) ?? [];
  const foundCore = found.filter((f) => f.kind === "core").length;
  const total = progress?.total ?? 0;
  const clues = questions.filter((q) => q.answer === "yes");

  return (
    <section className="rounded-[10px] border-[3px] border-ink bg-paper p-5 text-ink">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-[22px] uppercase">{t("heading")}</h2>
        {total > 0 && (
          <p className="flex items-center gap-2.5 text-sm font-extrabold" role="status">
            <span aria-hidden="true" className="flex gap-1">
              {Array.from({ length: total }, (_, i) => (
                <span key={i} className={`h-4 w-4 border-2 border-ink ${i < foundCore ? "bg-ink" : ""}`} />
              ))}
            </span>
            {t("count", { found: foundCore, total })}
          </p>
        )}
      </div>
      {found.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {found.map((fact) => (
            <li key={fact.position} className="reveal-in flex gap-2.5 text-[17px] font-bold leading-snug">
              <span aria-hidden="true" className="font-display font-normal">✓</span>
              {fact.text}
            </li>
          ))}
        </ul>
      )}
      {clues.length > 0 && (
        <>
          <h3 className={`text-sm font-extrabold text-ink/75 ${found.length > 0 ? "mt-4" : "mt-3"}`}>{t("yesHeading")}</h3>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {clues.map((clue) => (
              <li key={clue.id} className="flex items-baseline gap-2 text-base font-medium leading-snug">
                <span aria-hidden="true">•</span>
                <span className="min-w-0 flex-1">{clue.text}</span>
                {onPin && (
                  <button
                    type="button"
                    onClick={() => onPin(clue.id)}
                    className="shrink-0 cursor-pointer text-sm font-bold underline underline-offset-2"
                  >
                    {t("pin")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {found.length === 0 && clues.length === 0 && <p className="mt-2 text-base font-medium text-ink/75">{t("empty")}</p>}
    </section>
  );
}
