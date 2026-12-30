import { describe, expect, it } from "vitest";
import { calculateSaboteurBonus } from "./scoring";

describe("calculateSaboteurBonus", () => {
  it("pays the jackpot when unsolved and undetected", () => {
    expect(calculateSaboteurBonus(false, false)).toBe(150);
  });

  it("pays a reduced bonus when unsolved but identified", () => {
    expect(calculateSaboteurBonus(false, true)).toBe(75);
  });

  it("pays a small bonus when solved but undetected", () => {
    expect(calculateSaboteurBonus(true, false)).toBe(40);
  });

  it("pays nothing when solved and identified", () => {
    expect(calculateSaboteurBonus(true, true)).toBe(0);
  });
});
