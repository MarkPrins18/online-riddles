import { callRpc, type Client } from "./rpc";
import type { CaseProgress, MoodFilter, ReportReason } from "@/types/case";
import type { GameMode } from "@/types/room";

export type RoomSnapshot = { status: string; round: number; puzzleId: string | null; isRepeat: boolean };

/**
 * Starts the next case in one database transaction: picks one nobody in the
 * room has seen, passes the narrator role on, deals statements in Witness
 * mode. Safe to call twice or from two devices at once: a call that comes too
 * late changes nothing and just returns where the room is.
 */
export function beginCase(
  supabase: Client,
  roomId: string,
  action: "start" | "next" | "skip",
  options: { expectedPuzzleId?: string | null; narratorId?: string | null } = {}
): Promise<RoomSnapshot> {
  return callRpc(supabase, "begin_case", {
    room_id_input: roomId,
    action_input: action,
    expected_puzzle: options.expectedPuzzleId ?? null,
    narrator_input: options.narratorId ?? null,
  });
}

/** Narrator or host: show everyone what happened. */
export function resolveCase(
  supabase: Client,
  params: { roomId: string; puzzleId: string; solved: boolean; guessId?: string; locale: string }
): Promise<void> {
  return callRpc(supabase, "resolve_case", {
    room_id_input: params.roomId,
    puzzle_id_input: params.puzzleId,
    solved_input: params.solved,
    guess_input: params.guessId ?? null,
    locale_input: params.locale,
  });
}

export function rejectGuess(supabase: Client, guessId: string, locale: string): Promise<void> {
  return callRpc(supabase, "reject_guess", { guess_id_input: guessId, locale_input: locale });
}

export function finishGame(supabase: Client, roomId: string): Promise<void> {
  return callRpc(supabase, "finish_game", { room_id_input: roomId });
}

export function extendRound(supabase: Client, roomId: string, minutes = 5): Promise<void> {
  return callRpc(supabase, "extend_round", { room_id_input: roomId, minutes_input: minutes });
}

export function setFactFound(supabase: Client, roomId: string, position: number, found: boolean): Promise<void> {
  return callRpc(supabase, "set_fact_found", {
    room_id_input: roomId,
    position_input: position,
    found_input: found,
  });
}

export function getCaseProgress(supabase: Client, roomId: string, locale: string): Promise<CaseProgress> {
  return callRpc(supabase, "get_case_progress", { room_id_input: roomId, locale_input: locale });
}

/** "co": help tell this case. "skip": ask the narrator for another one. */
export function declareKnownCase(supabase: Client, roomId: string, choice: "co" | "skip"): Promise<void> {
  return callRpc(supabase, "declare_known_case", { room_id_input: roomId, choice_input: choice });
}

export function queueCase(
  supabase: Client,
  roomId: string,
  source: { slug: string } | { token: string }
): Promise<void> {
  return callRpc(supabase, "queue_case", {
    room_id_input: roomId,
    slug_input: "slug" in source ? source.slug : null,
    token_input: "token" in source ? source.token : null,
  });
}

export async function countFreshCases(
  supabase: Client,
  roomId: string,
  filter: { gameMode: GameMode; moodFilter: MoodFilter; themeIds: string[]; communityPackIds: string[] | null }
): Promise<{ total: number; fresh: number }> {
  const rows = await callRpc<Array<{ total: number; fresh: number }>>(supabase, "count_fresh_cases", {
    room_id_input: roomId,
    game_mode_input: filter.gameMode,
    mood_filter_input: filter.moodFilter,
    theme_ids: filter.themeIds,
    community_ids: filter.communityPackIds,
  });
  return rows[0] ?? { total: 0, fresh: 0 };
}

export type ReportTarget =
  /** `target`: the case's address, its secret link, or the id of a player-made case. */
  | { kind: "case"; target: string }
  /** Whatever is on the table in this room right now. */
  | { kind: "case"; roomId: string }
  | { kind: "pack" | "chat" | "player"; target: string };

/** Sends something to the people who look after the site. Reporting the same thing again replaces your earlier report. */
export function reportContent(supabase: Client, item: ReportTarget, reason: ReportReason, note: string): Promise<void> {
  return callRpc(supabase, "report_content", {
    kind_input: item.kind,
    reason_input: reason,
    note_input: note || null,
    target_input: "target" in item ? item.target : null,
    room_id_input: "roomId" in item ? item.roomId : null,
  });
}

export type Moment = "invite_shared" | "card_shared" | "evening_shared" | "weekly_shared" | "demo_finished";

/** Adds one to today's anonymous total. Never worth bothering anyone about, so failures are swallowed. */
export async function countMoment(supabase: Client, moment: Moment): Promise<void> {
  try {
    await callRpc(supabase, "count_moment", { moment_input: moment });
  } catch {
    // a missed count is fine
  }
}
