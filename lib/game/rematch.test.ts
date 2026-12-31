import { describe, expect, it } from "vitest";
import type { Room } from "@/types/room";
import { makeRoom as room } from "@/lib/testing/fixtures";
import { settingsFromRoom } from "./rematch";
import { DEFAULT_TEAM_LIVES } from "./settings";

const makeRoom = (overrides: Partial<Room> = {}) =>
  room({
    status: "finished",
    round: 4,
    round_duration_seconds: 900,
    max_rounds: 5,
    pack_theme_filter: ["theme-a", "theme-b"],
    community_pack_ids: ["pack-1"],
    hardcore_mode: true,
    team_lives_total: 3,
    team_lives_remaining: 0,
    saboteur_mode: true,
    coins_mode: true,
    game_mode: "classic",
    competitive: true,
    corkboard_mode: true,
    mood_filter: "family",
    difficulty_pref: "easy",
    ...overrides,
  });

describe("settingsFromRoom", () => {
  it("copies every setting a host can pick in the lobby", () => {
    expect(settingsFromRoom(makeRoom())).toEqual({
      roundDurationSeconds: 900,
      maxRounds: 5,
      packThemeFilter: ["theme-a", "theme-b"],
      communityPackIds: ["pack-1"],
      hardcoreMode: true,
      teamLives: 3,
      saboteurMode: true,
      coinsMode: true,
      gameMode: "classic",
      competitive: true,
      corkboardMode: true,
      moodFilter: "family",
      difficultyPref: "easy",
    });
  });

  it("turns a Snippers rematch into Witness, now that Snippers can't be started anymore", () => {
    expect(settingsFromRoom(makeRoom({ game_mode: "snippers" }))?.gameMode).toBe("witness");
  });

  it("uses the configured lives total, not what was left at the end", () => {
    expect(settingsFromRoom(makeRoom({ team_lives_total: 4, team_lives_remaining: 0 }))?.teamLives).toBe(4);
  });

  it("falls back to the default lives when hardcore mode was off", () => {
    const settings = settingsFromRoom(makeRoom({ hardcore_mode: false, team_lives_total: null }));
    expect(settings?.teamLives).toBe(DEFAULT_TEAM_LIVES);
  });

  it("keeps a timer-less room timer-less and 'all community packs' as null", () => {
    const settings = settingsFromRoom(makeRoom({ round_duration_seconds: null, community_pack_ids: null }));
    expect(settings?.roundDurationSeconds).toBeNull();
    expect(settings?.communityPackIds).toBeNull();
  });

  it("keeps an explicitly empty theme selection (community packs only)", () => {
    expect(settingsFromRoom(makeRoom({ pack_theme_filter: [] }))?.packThemeFilter).toEqual([]);
  });

  it("returns null for a room that was never started, so the lobby keeps its defaults", () => {
    expect(settingsFromRoom(makeRoom({ status: "lobby", pack_theme_filter: null }))).toBeNull();
  });
});
