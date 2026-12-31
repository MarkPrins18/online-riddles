import { describe, expect, it } from "vitest";
import { getRoundDeadline, hasMoreRounds, isRoundTimeUp } from "./rounds";

describe("hasMoreRounds", () => {
  it("plays exactly as many cases as the host picked", () => {
    let round = 0;
    let played = 1;
    while (hasMoreRounds(round, 3)) {
      round++;
      played++;
    }
    expect(played).toBe(3);
    expect(hasMoreRounds(0, 1)).toBe(false);
  });
});

describe("getRoundDeadline / isRoundTimeUp", () => {
  it("returns null when there's no round start or no duration limit", () => {
    expect(getRoundDeadline(null, 60)).toBeNull();
    expect(getRoundDeadline("2026-01-01T00:00:00.000Z", null)).toBeNull();
  });

  it("computes the deadline as start + duration", () => {
    const start = "2026-01-01T00:00:00.000Z";
    expect(getRoundDeadline(start, 60)).toBe(new Date(start).getTime() + 60000);
  });

  it("flags time up only once the deadline has passed", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const deadline = new Date(start).getTime() + 60000;
    expect(isRoundTimeUp(start, 60, deadline - 1)).toBe(false);
    expect(isRoundTimeUp(start, 60, deadline)).toBe(true);
  });

  it("is never time up when there's no duration limit", () => {
    expect(isRoundTimeUp("2026-01-01T00:00:00.000Z", null, Date.now())).toBe(false);
  });
});
