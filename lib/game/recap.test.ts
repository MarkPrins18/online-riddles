import { describe, expect, it } from "vitest";
import type { CaseLogEntry } from "@/types/caseLog";
import type { Guess } from "@/types/guess";
import type { Question } from "@/types/question";
import { computeRecap } from "./recap";

const log = (o: Partial<CaseLogEntry>) => ({ round: 0, outcome: "solved", questions_asked: 5, solver_name: null, narrator_name: null, ...o }) as CaseLogEntry;
const q = (player_name: string, o: Partial<Question> = {}) => ({ player_name, text: "Is het binnen?", is_best_question: false, ...o }) as Question;
const g = (player_name: string, text: string) => ({ player_name, text, status: "incorrect" }) as Guess;

describe("computeRecap", () => {
  it("counts the evening as a group result", () => {
    const recap = computeRecap([log({ round: 1, outcome: "unsolved", questions_asked: 9 }), log({})], [], []);
    expect(recap).toMatchObject({ played: 2, solved: 1, questionsAsked: 14 });
    expect(recap.cases.map((c) => c.round)).toEqual([0, 1]);
  });

  it("spreads the mentions instead of giving one person everything", () => {
    const recap = computeRecap(
      [log({ solver_name: "Noor", narrator_name: "Sanne" })],
      [g("Daan", "Het was een heel ingewikkeld complot met duiven")],
      [q("Noor", { is_best_question: true }), q("Bo", { is_best_question: true }), ...Array.from({ length: 5 }, () => q("Joris"))]
    );
    expect(recap.mentions.map((m) => [m.kind, m.name])).toEqual([
      ["breakthrough", "Noor"], ["sharpest", "Bo"], ["wildest", "Daan"], ["curious", "Joris"], ["tellers", "Sanne"],
    ]);
  });

  it("singles nobody out on a tie, and says nothing about an empty evening", () => {
    expect(computeRecap([], [], [q("A"), q("B"), q("A"), q("B")]).mentions).toEqual([]);
    expect(computeRecap([], [], [])).toMatchObject({ played: 0, solved: 0, mentions: [] });
  });
});
