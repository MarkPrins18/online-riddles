import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPresenceGrace } from "./presenceGrace";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createPresenceGrace", () => {
  it("doesn't call a page reload an absence", () => {
    const seen: string[][] = [];
    const grace = createPresenceGrace((ids) => seen.push([...ids].sort()), 8000);
    grace.update(["host", "me"]);
    grace.update(["me"]);
    vi.advanceTimersByTime(3000);
    grace.update(["me", "host"]);
    vi.advanceTimersByTime(20000);
    expect(seen.every((ids) => ids.includes("host"))).toBe(true);
  });

  it("does notice someone who stays away", () => {
    const onChange = vi.fn();
    const grace = createPresenceGrace(onChange, 8000);
    grace.update(["host", "me"]);
    grace.update(["me"]);
    vi.advanceTimersByTime(8001);
    expect(onChange).toHaveBeenLastCalledWith(new Set(["me"]));
  });

  it("stops quietly when the page closes", () => {
    const onChange = vi.fn();
    const grace = createPresenceGrace(onChange, 8000);
    grace.update(["host"]);
    grace.update([]);
    onChange.mockClear();
    grace.stop();
    vi.advanceTimersByTime(20000);
    expect(onChange).not.toHaveBeenCalled();
  });
});
