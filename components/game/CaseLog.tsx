import { useTranslations } from "next-intl";
import type { CaseLogEntry } from "@/types/caseLog";

/** Live, growing record of every round played this session — visible to everyone. */
export function CaseLog({ entries }: { entries: CaseLogEntry[] }) {
  const t = useTranslations("CaseLog");
  const tDifficulty = useTranslations("Difficulty");

  if (entries.length === 0) return null;

  const ordered = [...entries].sort((a, b) => b.round - a.round);

  return (
    <div>
      <p className="mb-4 font-display text-xl uppercase text-text-primary">
        {t("heading")}
      </p>
      <ul className="flex max-h-48 flex-col gap-6 overflow-y-auto">
        {ordered.map((entry) => (
          <li key={entry.id} className="text-sm">
            <span className="text-text-primary">
              {t("caseLabel", { round: entry.round + 1, difficulty: tDifficulty(entry.difficulty) })}
            </span>
            <p className="mt-0.5 text-text-secondary">
              {entry.puzzle_title} ·{" "}
              {entry.outcome === "solved" ? (
                <span className="text-text-primary">
                  {entry.solver_name
                    ? t("solvedBy", { name: entry.solver_name, count: entry.questions_asked })
                    : t("solvedTogether", { count: entry.questions_asked })}
                </span>
              ) : (
                <span className="text-danger">{t("unsolved")}</span>
              )}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
