import type { Room, RoomSettingsInput } from "@/types/room";
import { DEFAULT_TEAM_LIVES } from "./settings";


/**
 * Reads a room's stored settings back into the lobby's form shape — used to
 * carry a finished room's settings over into its rematch room, and to seed
 * the lobby form from whatever that rematch room already has.
 *
 * Returns null for a room that was never configured: a fresh room only gets
 * its settings written when the host presses Start, and pack_theme_filter is
 * null until then (Start always writes an array, possibly empty), so null
 * there means "keep the lobby's own defaults".
 */
export function settingsFromRoom(room: Room): RoomSettingsInput | null {
  if (room.pack_theme_filter === null) return null;

  return {
    roundDurationSeconds: room.round_duration_seconds,
    maxRounds: room.max_rounds,
    packThemeFilter: room.pack_theme_filter,
    communityPackIds: room.community_pack_ids,
    hardcoreMode: room.hardcore_mode,
    teamLives: room.team_lives_total ?? DEFAULT_TEAM_LIVES,
    saboteurMode: room.saboteur_mode,
    coinsMode: room.coins_mode,
    // Snippers can't be started anymore; a rematch of one becomes Witness.
    gameMode: room.game_mode === "snippers" ? "witness" : room.game_mode,
    competitive: room.competitive,
    corkboardMode: room.corkboard_mode,
    moodFilter: room.mood_filter,
    difficultyPref: room.difficulty_pref,
  };
}
