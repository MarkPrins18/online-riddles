import { describe, expect, it } from "vitest";
import type { Question } from "@/types/question";
import {
  isFlaggableAnswer,
  lieFlagsNeeded,
  myOpenQuestion,
  secondsUntilExpirable,
  snippersNextRoundAnchor,
} from "./snippers";

function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1",
    room_id: "r",
    puzzle_id: "p",
    player_id: "me",
    player_name: "Sanne",
    text: "?",
    answer: null,
    answered_at: null,
    custom_response: null,
    is_best_question: false,
    round: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    refund_blocked: false,
    target_player_id: "daan",
    lie_confirmed: false,
    is_whisper: false,
    ...overrides,
  };
}

describe("myOpenQuestion", () => {
  it("finds my unanswered question this round", () => {
    const open = makeQuestion({ id: "open" });
    expect(myOpenQuestion([makeQuestion({ answer: "yes" }), open], "me", 1)).toBe(open);
  });

  it("ignores other players, other rounds and answered questions", () => {
    const questions = [
      makeQuestion({ player_id: "daan" }),
      makeQuestion({ round: 0 }),
      makeQuestion({ answer: "expired" }),
    ];
    expect(myOpenQuestion(questions, "me", 1)).toBeNull();
  });
});

describe("secondsUntilExpirable", () => {
  const created = Date.parse("2026-01-01T00:00:00.000Z");

  it("counts down the 30 second grace period", () => {
    expect(secondsUntilExpirable(makeQuestion(), created + 10_500)).toBe(20);
  });

  it("is 0 once the question may be taken back", () => {
    expect(secondsUntilExpirable(makeQuestion(), created + 31_000)).toBe(0);
  });
});

describe("lieFlagsNeeded", () => {
  it("needs a strict majority of the other players", () => {
    expect(lieFlagsNeeded(3)).toBe(2); // 2 voters
    expect(lieFlagsNeeded(4)).toBe(2); // 3 voters
    expect(lieFlagsNeeded(5)).toBe(3); // 4 voters
    expect(lieFlagsNeeded(6)).toBe(3); // 5 voters
  });
});

describe("isFlaggableAnswer", () => {
  it("only real answers can be flagged", () => {
    expect(isFlaggableAnswer(makeQuestion({ answer: "not_mine" }))).toBe(true);
    expect(isFlaggableAnswer(makeQuestion({ answer: "expired" }))).toBe(false);
    expect(isFlaggableAnswer(makeQuestion({ answer: null }))).toBe(false);
  });
});

describe("snippersNextRoundAnchor", () => {
  it("pushes the countdown back by the lie-check window", () => {
    expect(snippersNextRoundAnchor("2026-01-01T00:00:00.000Z")).toBe("2026-01-01T00:01:00.000Z");
    expect(snippersNextRoundAnchor(null)).toBeNull();
  });
});
