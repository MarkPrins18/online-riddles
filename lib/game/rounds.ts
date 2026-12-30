/** Rounds count from 0, so the last of `maxRounds` cases is round `maxRounds - 1`. */
export function hasMoreRounds(currentRound: number, maxRounds: number): boolean {
  return currentRound < maxRounds - 1;
}

/** Epoch ms the round's time limit expires at, or null if there is no limit. */
export function getRoundDeadline(
  roundStartedAt: string | null,
  durationSeconds: number | null
): number | null {
  if (!roundStartedAt || durationSeconds === null) return null;
  return new Date(roundStartedAt).getTime() + durationSeconds * 1000;
}

export function isRoundTimeUp(
  roundStartedAt: string | null,
  durationSeconds: number | null,
  now: number
): boolean {
  const deadline = getRoundDeadline(roundStartedAt, durationSeconds);
  return deadline !== null && now >= deadline;
}
