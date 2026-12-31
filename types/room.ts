import type { DifficultyPref, MoodFilter } from "./case";

export type RoomStatus = "lobby" | "playing" | "revealed" | "finished";

/**
 * "classic": one Verteller answers everyone. "witness": every player holds
 * different statements (experimental). "snippers": the older take on that
 * idea; can't be started anymore, rooms that were playing it can finish.
 */
export type GameMode = "classic" | "snippers" | "witness";

export type Room = {
  id: string;
  code: string;
  status: RoomStatus;
  narrator_id: string | null;
  current_puzzle_id: string | null;
  round: number;
  round_started_at: string | null;
  played_puzzle_ids: string[];
  round_duration_seconds: number | null;
  max_rounds: number;
  pack_theme_filter: string[] | null;
  community_pack_ids: string[] | null;
  hardcore_mode: boolean;
  team_lives_total: number | null;
  team_lives_remaining: number | null;
  saboteur_mode: boolean;
  host_id: string;
  created_at: string;
  revealed_at: string | null;
  /** Set on a finished room once its host starts a rematch: the new room's code, so the other players can follow. */
  rematch_code: string | null;
  /** Coins mode: a question costs a coin (see lib/game/coins.ts). */
  coins_mode: boolean;
  game_mode: GameMode;
  /** Points are opt-in; without this the evening is played as one team. */
  competitive: boolean;
  corkboard_mode: boolean;
  mood_filter: MoodFilter;
  difficulty_pref: DifficultyPref;
  /** Someone here has seen this case before: everything suitable was used up. */
  case_is_repeat: boolean;
  /** Goes up whenever something changed that has to be read through an RPC (key facts, witness votes). */
  live_rev: number;
  queued_puzzle_id: string | null;
  round_has_saboteur: boolean;
  witness_attempts: number;
  witness_hints: number;
};

export type RoomSettingsInput = {
  roundDurationSeconds: number | null;
  maxRounds: number;
  packThemeFilter: string[];
  /** null = every published community pack, [] = none, else an explicit pack-id subset. */
  communityPackIds: string[] | null;
  hardcoreMode: boolean;
  teamLives: number;
  saboteurMode: boolean;
  coinsMode: boolean;
  gameMode: GameMode;
  competitive: boolean;
  corkboardMode: boolean;
  moodFilter: MoodFilter;
  difficultyPref: DifficultyPref;
};
