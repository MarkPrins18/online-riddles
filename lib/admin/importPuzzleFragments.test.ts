import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validatePuzzleFragmentsPayload } from "./importPuzzleFragments";

describe("validatePuzzleFragmentsPayload", () => {
  it("accepts every checked-in fragments file", () => {
    for (const file of readdirSync("packs/fragments")) {
      const payload = validatePuzzleFragmentsPayload(JSON.parse(readFileSync(`packs/fragments/${file}`, "utf-8")));
      const packTitles = (JSON.parse(readFileSync(`packs/${payload.pack}.json`, "utf-8")) as { puzzles: { title: string }[] })
        .puzzles.map((p) => p.title);
      for (const puzzle of payload.puzzles) {
        expect(packTitles).toContain(puzzle.title);
        expect(Object.keys(puzzle.fragments).sort()).toEqual(["en", "nl"]);
      }
    }
  });

  it("rejects a puzzle with the wrong number of fragments", () => {
    const fragment = { text: "x", options: ["a", "b", "c"], correct: 0 };
    expect(() =>
      validatePuzzleFragmentsPayload({ pack: "p", puzzles: [{ title: "t", fragments: { nl: [fragment] } }] })
    ).toThrow(/precies 6/);
  });

  it("rejects an out-of-range correct option", () => {
    const fragments = Array.from({ length: 6 }, () => ({ text: "x", options: ["a", "b", "c"], correct: 3 }));
    expect(() => validatePuzzleFragmentsPayload({ pack: "p", puzzles: [{ title: "t", fragments: { nl: fragments } }] })).toThrow(
      /correct/
    );
  });
});
