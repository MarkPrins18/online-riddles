export type Player = {
  id: string;
  room_id: string;
  user_id: string | null;
  name: string;
  is_narrator: boolean;
  score: number;
  is_host: boolean;
  is_spectator: boolean;
  joined_at: string;
  /** Coins mode balance as last written — settle it with lib/game/coins.ts before showing it. */
  coins: number;
  coins_refilled_at: string;
  /** The case this player already knew and helps to tell. Only counts while it's the room's current case. */
  co_narrator_puzzle: string | null;
  /** The case this player asked to swap because they know it. */
  wants_skip_puzzle: string | null;
};

export type PlayerPresence = {
  player_id: string;
  name: string;
  online_at: string;
};
