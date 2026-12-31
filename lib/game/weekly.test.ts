import { describe, expect, it } from "vitest";
import { answerTrail, verdictFor } from "./weekly";

const progress = (o: object) => ({ asked: [1, 2, 3], hintsUsed: 0, attempts: 1, solved: true, finished: true, ...o });

describe("weekly results", () => {
  it("shares the shape of the investigation without any words", () => {
    expect(answerTrail([{ answer: "no" }, { answer: "yes" }, { answer: "irrelevant" }])).toBe("🟥⬜⬛");
  });
  it("describes how it went", () => {
    expect(verdictFor(progress({}))).toBe("sharp");
    expect(verdictFor(progress({ hintsUsed: 1 }))).toBe("solid");
    expect(verdictFor(progress({ attempts: 2 }))).toBe("solved");
    expect(verdictFor(progress({ asked: Array(10).fill(1) }))).toBe("solved");
    expect(verdictFor(progress({ solved: false, attempts: 2 }))).toBe("unsolved");
  });
});
