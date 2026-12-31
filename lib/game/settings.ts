import type { RoomSettingsInput } from "@/types/room";

export const DEFAULT_TEAM_LIVES = 5;

/**
 * What a new room plays with if the host changes nothing: a short evening,
 * one team, no clock, nothing to explain. Everything else is opt-in.
 */
export const DEFAULT_SETTINGS: RoomSettingsInput = {
  roundDurationSeconds: null,
  maxRounds: 3,
  packThemeFilter: [],
  communityPackIds: [],
  hardcoreMode: false,
  teamLives: DEFAULT_TEAM_LIVES,
  saboteurMode: false,
  coinsMode: false,
  gameMode: "classic",
  competitive: false,
  corkboardMode: false,
  moodFilter: "dark",
  difficultyPref: "mixed",
};

export const ROUND_COUNT_OPTIONS = [1, 3, 5, 7, 10];
export const DURATION_OPTIONS: Array<{ value: number | null; labelKey: string }> = [
  { value: null, labelKey: "durationNone" },
  { value: 300, labelKey: "duration5" },
  { value: 600, labelKey: "duration10" },
  { value: 900, labelKey: "duration15" },
  { value: 1200, labelKey: "duration20" },
];
export const TEAM_LIVES_OPTIONS = [3, 5, 7, 10];
export const MIN_PLAYERS = { classic: 2, witness: 3, snippers: 3 } as const;
export const MAX_PLAYERS = 20;

/** How many of the optional extra rules are on, for the one-line summary in the lobby. */
export function countExtraRules(s: RoomSettingsInput): number {
  if (s.gameMode !== "classic") return 0;
  return [s.competitive, s.hardcoreMode, s.saboteurMode, s.coinsMode, s.corkboardMode].filter(Boolean).length;
}
