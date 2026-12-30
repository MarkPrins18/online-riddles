import type { Player } from "@/types/player";
import type { Room } from "@/types/room";

/** After this long without a question, theory or hint, the narrator gets a nudge with the next written hint. */
export const QUIET_AFTER_MS = 2.5 * 60 * 1000;

type Stamped = { created_at: string };

export function isQuiet({
  now,
  startedAt,
  questions,
  guesses,
  hints,
}: {
  now: number;
  startedAt: string | null;
  questions: Stamped[];
  guesses: Stamped[];
  hints: Stamped[];
}): boolean {
  if (!startedAt) return false;
  const last = Math.max(
    new Date(startedAt).getTime(),
    ...[...questions, ...guesses, ...hints].map((x) => new Date(x.created_at).getTime())
  );
  return now - last >= QUIET_AFTER_MS;
}

/** Helps to tell the current case because they already knew it. */
export function isCoNarrator(player: Player | undefined, room: Room): boolean {
  return !!player && room.game_mode === "classic" && !!room.current_puzzle_id && player.co_narrator_puzzle === room.current_puzzle_id;
}

/**
 * Who tells the next case: the player after the current narrator in join
 * order, skipping anyone whose phone is away right now. null leaves the choice
 * to the database, which rotates without knowing who's online.
 */
export function pickNextTeller(players: Player[], currentNarratorId: string | null, online: Set<string>): Player | null {
  const seats = players
    .filter((p) => !p.is_spectator)
    .sort((a, b) => a.joined_at.localeCompare(b.joined_at) || a.id.localeCompare(b.id));
  const start = seats.findIndex((p) => p.id === currentNarratorId);
  for (let step = 1; step <= seats.length; step++) {
    const candidate = seats[(start + step) % seats.length];
    if (candidate.id !== currentNarratorId && online.has(candidate.id)) return candidate;
  }
  return null;
}
