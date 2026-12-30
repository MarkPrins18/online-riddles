import { describe, expect, it } from "vitest";
import type { Player } from "@/types/player";
import type { Room } from "@/types/room";
import { isCoNarrator, isQuiet, pickNextTeller, QUIET_AFTER_MS } from "./narrator";

const p = (id: string, joined: number, o: Partial<Player> = {}) =>
  ({ id, joined_at: `2026-01-01T00:00:0${joined}Z`, is_spectator: false, co_narrator_puzzle: null, ...o }) as Player;

describe("pickNextTeller", () => {
  const players = [p("c", 3), p("a", 1), p("b", 2)];
  it("goes round in join order", () => {
    const online = new Set(["a", "b", "c"]);
    expect(pickNextTeller(players, "a", online)?.id).toBe("b");
    expect(pickNextTeller(players, "c", online)?.id).toBe("a");
    expect(pickNextTeller(players, null, online)?.id).toBe("a");
  });
  it("skips players who are away and spectators", () => {
    expect(pickNextTeller(players, "a", new Set(["a", "c"]))?.id).toBe("c");
    expect(pickNextTeller([p("a", 1), p("b", 2, { is_spectator: true })], "a", new Set(["a", "b"]))).toBeNull();
  });
});

describe("isQuiet", () => {
  const start = Date.parse("2026-01-01T20:00:00Z");
  const base = { startedAt: new Date(start).toISOString(), questions: [], guesses: [], hints: [] };
  it("counts from the last thing that happened", () => {
    expect(isQuiet({ ...base, now: start + QUIET_AFTER_MS - 1 })).toBe(false);
    expect(isQuiet({ ...base, now: start + QUIET_AFTER_MS })).toBe(true);
    const hints = [{ created_at: new Date(start + 60_000).toISOString() }];
    expect(isQuiet({ ...base, hints, now: start + QUIET_AFTER_MS })).toBe(false);
  });
});

describe("isCoNarrator", () => {
  const room = { game_mode: "classic", current_puzzle_id: "x" } as Room;
  it("only holds for the case they said they knew", () => {
    expect(isCoNarrator(p("a", 1, { co_narrator_puzzle: "x" }), room)).toBe(true);
    expect(isCoNarrator(p("a", 1, { co_narrator_puzzle: "vorige" }), room)).toBe(false);
    expect(isCoNarrator(p("a", 1), { ...room, current_puzzle_id: null })).toBe(false);
    expect(isCoNarrator(undefined, room)).toBe(false);
  });
});
