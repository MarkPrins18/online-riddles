// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { charsPerTick, useTypewriter } from "./useTypewriter";

describe("charsPerTick", () => {
  it("types one character per tick for short texts", () => {
    // 10 chars × 30ms = 300ms → 10 ticks of 30ms → 1 char each
    expect(charsPerTick(10, 30, 3500, 30)).toBe(1);
  });

  it("speeds up so long texts still finish within the cap", () => {
    // 1000 chars × 22ms = 22s, capped at 3000ms → 100 ticks → 10 chars each
    expect(charsPerTick(1000, 22, 3000, 30)).toBe(10);
  });

  it("never returns zero, even for empty text", () => {
    expect(charsPerTick(0, 22, 3500, 30)).toBe(1);
  });
});

describe("useTypewriter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows nothing before the start delay, then types the whole text", () => {
    const { result } = renderHook(() => useTypewriter("Hallo", { startDelayMs: 500, msPerChar: 30 }));
    expect(result.current.visibleText).toBe("");
    expect(result.current.isDone).toBe(false);

    act(() => vi.advanceTimersByTime(500 + 30 * 2));
    expect(result.current.visibleText).toBe("Ha");

    act(() => vi.advanceTimersByTime(30 * 10));
    expect(result.current.visibleText).toBe("Hallo");
    expect(result.current.isDone).toBe(true);
  });

  it("shows everything at once when skipped (reduced motion)", () => {
    const { result } = renderHook(() => useTypewriter("Hallo", { startDelayMs: 500, skip: true }));
    expect(result.current.visibleText).toBe("Hallo");
    expect(result.current.isDone).toBe(true);
  });

  it("jumps to the full text when finished early", () => {
    const { result } = renderHook(() => useTypewriter("Een lange oplossing", { startDelayMs: 500 }));
    act(() => result.current.finish());
    expect(result.current.visibleText).toBe("Een lange oplossing");
    expect(result.current.isDone).toBe(true);
  });
});
