import { describe, expect, it } from "vitest";
import type { SnipperCardHand, SnipperCardPlay } from "@/types/snippers";
import { canAffordCard, cardCost, hasPlayedCard, secondsFrozen } from "./snippersCards";

const hand = (card: SnipperCardHand["card"], used = false): SnipperCardHand => ({
  room_id: "r",
  round: 0,
  player_id: "me",
  card,
  used,
});

function play(overrides: Partial<SnipperCardPlay>): SnipperCardPlay {
  return {
    id: "x",
    room_id: "r",
    round: 0,
    player_id: "daan",
    card: "freeze",
    target_player_id: "me",
    question_id: null,
    was_free: false,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

const START = Date.parse("2026-01-01T00:00:00.000Z");

describe("cardCost / canAffordCard", () => {
  it("is free when it's my unused free card", () => {
    expect(cardCost(hand("burglary"), "burglary")).toBe(0);
    expect(cardCost(hand("burglary", true), "burglary")).toBe(3);
    expect(cardCost(hand("cheat"), "burglary")).toBe(3);
  });

  it("keeps a coin for the question when whispering", () => {
    expect(canAffordCard(1, null, "whisper")).toBe(false);
    expect(canAffordCard(2, null, "whisper")).toBe(true);
    expect(canAffordCard(1, hand("whisper"), "whisper")).toBe(true);
  });
});

describe("secondsFrozen", () => {
  it("counts down 30 seconds from the freeze", () => {
    expect(secondsFrozen([play({})], "me", START + 10_000)).toBe(20);
    expect(secondsFrozen([play({})], "me", START + 31_000)).toBe(0);
    expect(secondsFrozen([play({ target_player_id: "lot" })], "me", START)).toBe(0);
  });
});

describe("hasPlayedCard", () => {
  it("is per player and per card", () => {
    expect(hasPlayedCard([play({})], "daan", "freeze")).toBe(true);
    expect(hasPlayedCard([play({})], "daan", "cheat")).toBe(false);
    expect(hasPlayedCard([play({})], "me", "freeze")).toBe(false);
  });
});
