import type { Question } from "@/types/question";

// Mirrors supabase/schema.sql's Snippers section: the asker may take back
// an unanswered question after this long (expire_snippers_question).
export const SNIPPERS_EXPIRE_SECONDS = 30;
// Fewer than 3 and there's nobody to play the "who knows what" game with:
// 2 players would just be asking each other everything.
export const MIN_PLAYERS_FOR_SNIPPERS = 3;
export const SNIPPERS_FRAGMENT_COUNT = 6;

/** The one question I'm still waiting on this round, if any (only one may be open at a time). */
export function myOpenQuestion(questions: Question[], playerId: string, round: number): Question | null {
  return questions.find((q) => q.player_id === playerId && q.round === round && q.answer === null) ?? null;
}

/** Seconds until the asker may take an unanswered question back; 0 once allowed. */
export function secondsUntilExpirable(question: Question, now: number): number {
  const elapsed = (now - new Date(question.created_at).getTime()) / 1000;
  return Math.max(0, Math.ceil(SNIPPERS_EXPIRE_SECONDS - elapsed));
}

/**
 * Flags needed to confirm a lie: more than half of the players who could
 * flag it — everyone playing except the answerer (flag_snippers_lie).
 */
export function lieFlagsNeeded(activePlayerCount: number): number {
  const voters = Math.max(0, activePlayerCount - 1);
  return Math.floor(voters / 2) + 1;
}

/** Snippers questions that got a real answer — the ones the lie check is about. */
export function isFlaggableAnswer(question: Question): boolean {
  return question.answer === "yes" || question.answer === "no" || question.answer === "not_mine";
}

// After a Snippers reveal everyone reads all six fragments and checks the
// answers they got for lies — 10 seconds (the classic countdown) is far too
// short for that, so the next-round countdown starts this much later.
export const SNIPPERS_LIE_CHECK_SECONDS = 60;

/** Where the next-round countdown starts counting from in a Snippers round. */
export function snippersNextRoundAnchor(revealedAt: string | null): string | null {
  if (!revealedAt) return null;
  return new Date(new Date(revealedAt).getTime() + SNIPPERS_LIE_CHECK_SECONDS * 1000).toISOString();
}
