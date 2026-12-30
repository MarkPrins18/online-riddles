import { describe, expect, it } from "vitest";
import type { WitnessState } from "@/types/case";
import { readyToSubmit, tallyQuestion, votesNeeded } from "./witness";

const state = (votes: WitnessState["votes"]): WitnessState => ({
  puzzleId: "p", statements: [], tries: [], hints: [], hintsLeft: 2, votes,
  questions: [0, 1].map((position) => ({ position, prompt: "?", options: ["a", "b", "c", "d"], correct: null })),
});

describe("witness votes", () => {
  it("shows no counts until you have chosen yourself", () => {
    const hidden = state([{ playerId: "x", position: 0, choice: null }]);
    expect(tallyQuestion(hidden, 0, "me")).toEqual({ counts: null, mine: null, voted: 1, leading: null });
  });
  it("finds the leader, and none on a tie", () => {
    const votes = [["x", 1], ["me", 1], ["y", 3]].map(([playerId, choice]) => ({ playerId: String(playerId), position: 0, choice: Number(choice) }));
    expect(tallyQuestion(state(votes), 0, "me")).toEqual({ counts: [0, 2, 0, 1], mine: 1, voted: 3, leading: 1 });
    expect(tallyQuestion(state(votes.slice(1)), 0, "me").leading).toBeNull();
  });
  it("needs more than half on every question", () => {
    expect([3, 4, 5, 8].map(votesNeeded)).toEqual([2, 3, 3, 5]);
    const both = (n: number) => [0, 1].flatMap((position) => Array.from({ length: n }, (_, i) => ({ playerId: `p${i}`, position, choice: 0 })));
    expect(readyToSubmit(state(both(2)), 4)).toBe(false);
    expect(readyToSubmit(state(both(3)), 4)).toBe(true);
    expect(readyToSubmit(state(both(3).filter((v) => v.position === 0)), 4)).toBe(false);
  });
});
