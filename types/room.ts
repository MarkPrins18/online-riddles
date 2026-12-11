export type RoomStatus = "lobby" | "playing" | "revealed" | "finished";

/** "classic": one Verteller answers everyone. "snippers": every player holds part of the solution. */
export type GameMode = "classic" | "snippers";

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
};
