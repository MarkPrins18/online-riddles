import { describe, expect, it } from "vitest";
import {
  COINS_MAX,
  COIN_REFILL_SECONDS,
  coinErrorCode,
  msUntilNextCoin,
  settleCoins,
} from "./coins";

const STEP = COIN_REFILL_SECONDS * 1000;

describe("settleCoins", () => {
  it("changes nothing before a full interval has passed", () => {
    const balance = { coins: 2, refilledAtMs: 0 };
    expect(settleCoins(balance, STEP - 1)).toEqual(balance);
  });

  it("adds one coin per full interval and keeps partial progress", () => {
    expect(settleCoins({ coins: 1, refilledAtMs: 0 }, 2 * STEP + 500)).toEqual({
      coins: 3,
      refilledAtMs: 2 * STEP,
    });
  });

  it("stops at the cap and restarts the clock there", () => {
    expect(settleCoins({ coins: 4, refilledAtMs: 0 }, 10 * STEP)).toEqual({
      coins: COINS_MAX,
      refilledAtMs: 10 * STEP,
    });
  });

  it("keeps the clock pinned to now while already at the cap", () => {
    expect(settleCoins({ coins: COINS_MAX, refilledAtMs: 0 }, 123)).toEqual({
      coins: COINS_MAX,
      refilledAtMs: 123,
    });
  });
});

describe("msUntilNextCoin", () => {
  it("counts down within the current interval", () => {
    expect(msUntilNextCoin({ coins: 0, refilledAtMs: 0 }, 30_000)).toBe(STEP - 30_000);
  });

  it("accounts for coins already earned", () => {
    expect(msUntilNextCoin({ coins: 0, refilledAtMs: 0 }, STEP + 1000)).toBe(STEP - 1000);
  });

  it("is null at the cap", () => {
    expect(msUntilNextCoin({ coins: COINS_MAX, refilledAtMs: 0 }, 0)).toBeNull();
  });
});

describe("coinErrorCode", () => {
  it("recognises the coin error codes", () => {
    expect(coinErrorCode({ code: "CN001", message: "x" })).toBe("CN001");
    expect(coinErrorCode({ code: "CN002" })).toBe("CN002");
  });

  it("ignores anything else", () => {
    expect(coinErrorCode({ code: "23505" })).toBeNull();
    expect(coinErrorCode(new Error("boom"))).toBeNull();
    expect(coinErrorCode(null)).toBeNull();
  });
});
