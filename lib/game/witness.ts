import type { WitnessState } from "@/types/case";

export type Tally = {
  /** Votes per option, or null while you haven't chosen yourself (then it's hidden). */
  counts: number[] | null;
  mine: number | null;
  voted: number;
  /** The option with strictly the most votes, if there is one and you may see it. */
  leading: number | null;
};

export function tallyQuestion(state: WitnessState, position: number, playerId: string): Tally {
  const question = state.questions.find((q) => q.position === position);
  const votes = state.votes.filter((v) => v.position === position);
  const mine = votes.find((v) => v.playerId === playerId)?.choice ?? null;
  const visible = votes.length > 0 && votes.every((v) => v.choice !== null);
  if (!question || !visible) return { counts: null, mine, voted: votes.length, leading: null };
  const counts = question.options.map((_, i) => votes.filter((v) => v.choice === i).length);
  const top = Math.max(...counts);
  return { counts, mine, voted: votes.length, leading: counts.filter((c) => c === top).length === 1 ? counts.indexOf(top) : null };
}

/** Mirrors submit_witness_theory: more than half must have voted on every question. */
export function votesNeeded(activePlayers: number): number {
  return Math.floor(activePlayers / 2) + 1;
}

export function readyToSubmit(state: WitnessState, activePlayers: number): boolean {
  return (
    state.questions.length > 0 &&
    state.questions.every((q) => state.votes.filter((v) => v.position === q.position).length >= votesNeeded(activePlayers))
  );
}
