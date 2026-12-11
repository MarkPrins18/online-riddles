// Coins mode: asking a question costs a coin, a "yes" hands it back, and a
// coin trickles in every COIN_REFILL_SECONDS up to COINS_MAX. Every rule here
// is mirrored in supabase/schema.sql (settle_player_coins and the question
// triggers) — the database is what actually enforces it; this copy only
// lets the client show the same numbers without a round-trip per second.

export const COINS_START = 4;
export const COINS_MAX = 6;
export const COIN_REFILL_SECONDS = 90;

const REFILL_MS = COIN_REFILL_SECONDS * 1000;

export type CoinBalance = {
  coins: number;
  /** When the refill clock last ticked (ms since epoch). Meaningless while at COINS_MAX. */
  refilledAtMs: number;
};

/**
 * Applies every refill earned since `refilledAtMs`. The clock only runs
 * below the cap, so reaching (or sitting at) the cap resets it to `nowMs`;
 * otherwise it advances by whole intervals, keeping partial progress toward
 * the next coin.
 */
export function settleCoins(balance: CoinBalance, nowMs: number): CoinBalance {
  if (balance.coins >= COINS_MAX) {
    return { coins: balance.coins, refilledAtMs: nowMs };
  }

  const gained = Math.floor((nowMs - balance.refilledAtMs) / REFILL_MS);
  if (gained <= 0) return balance;

  const coins = Math.min(COINS_MAX, balance.coins + gained);
  return {
    coins,
    refilledAtMs: coins >= COINS_MAX ? nowMs : balance.refilledAtMs + gained * REFILL_MS,
  };
}

/** Milliseconds until the next refill coin, or null when already at the cap. */
export function msUntilNextCoin(balance: CoinBalance, nowMs: number): number | null {
  const settled = settleCoins(balance, nowMs);
  if (settled.coins >= COINS_MAX) return null;
  return Math.max(0, settled.refilledAtMs + REFILL_MS - nowMs);
}

export function coinBalanceFromPlayer(player: { coins: number; coins_refilled_at: string }): CoinBalance {
  return { coins: player.coins, refilledAtMs: new Date(player.coins_refilled_at).getTime() };
}

/** Postgres error codes raised by the coin triggers/RPC (see schema.sql). */
export const COIN_ERROR_NO_COINS = "CN001";
export const COIN_ERROR_RECIPIENT_FULL = "CN002";

export function coinErrorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (code === COIN_ERROR_NO_COINS || code === COIN_ERROR_RECIPIENT_FULL) return code;
  }
  return null;
}
