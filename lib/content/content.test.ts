import { describe, expect, it } from "vitest";
import { guessingOdds } from "./guessing";
import { loadCases } from "./load";
import { validateCases, type WeeklyCaseFile } from "./schema";

const cases = loadCases();
const weekly = cases.filter((c): c is WeeklyCaseFile => c.kind === "weekly");
const WEEK = 7 * 24 * 60 * 60 * 1000;

describe("the case files", () => {
  it("pass every mechanical check", () => {
    expect(validateCases(cases)).toEqual([]);
  });

  it("have a weekly case for every Monday in a row", () => {
    const days = weekly.map((c) => new Date(`${c.publishOn}T00:00:00Z`).getTime()).sort((a, b) => a - b);
    for (let i = 1; i < days.length; i++) expect(days[i] - days[i - 1]).toBe(WEEK);
  });

  it.each(weekly.map((c) => [c.slug, c] as const))("%s can't be won without reasoning", (_slug, c) => {
    const odds = guessingOdds(c, 3000);
    expect(odds.clicker).toBeLessThan(0.01);
    expect(odds.hunch).toBeLessThan(0.1);
  });
});
