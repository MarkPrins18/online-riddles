import type { WeeklyCase, WeeklyQuestion } from "@/types/case";

/** The order of answers as a row of squares: shows how it went, says nothing about the case. */
export function answerTrail(asked: Pick<WeeklyQuestion, "answer">[]): string {
  return asked.map((q) => (q.answer === "yes" ? "⬜" : q.answer === "no" ? "🟥" : "⬛")).join("");
}

export type Verdict = "sharp" | "solid" | "solved" | "unsolved";

/** A description, not a score to chase: there's no streak, no average and nobody to beat. */
export function verdictFor(progress: Pick<WeeklyCase["progress"], "solved" | "attempts" | "asked" | "hintsUsed">): Verdict {
  if (!progress.solved) return "unsolved";
  if (progress.attempts > 1) return "solved";
  if (progress.asked.length <= 6 && progress.hintsUsed === 0) return "sharp";
  return progress.asked.length <= 9 ? "solid" : "solved";
}
