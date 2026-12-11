"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import {
  COINS_MAX,
  COIN_ERROR_NO_COINS,
  COIN_ERROR_RECIPIENT_FULL,
  coinBalanceFromPlayer,
  coinErrorCode,
  msUntilNextCoin,
  settleCoins,
} from "@/lib/game/coins";
import { giveCoin } from "@/lib/supabase/coins";

function formatCountdown(ms: number): string {
  const totalSeconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Coins mode: the rader's own balance (yellow — it's what *you* spend),
 * the countdown to the next refill coin, and a way to hand one to a
 * teammate. The numbers are settled locally from the last written balance
 * every tick; the database re-settles and enforces them on every write.
 */
export function CoinPurse({
  supabase,
  me,
  teammates,
  now,
}: {
  supabase: SupabaseClient<Database>;
  me: Player;
  /** Players a coin may go to: not the narrator, not a spectator, not me. */
  teammates: Player[];
  now: number;
}) {
  const [recipientId, setRecipientId] = useState("");
  const [isGiving, setIsGiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("CoinPurse");

  const balance = coinBalanceFromPlayer(me);
  const { coins } = settleCoins(balance, now);
  const nextCoinMs = msUntilNextCoin(balance, now);
  const recipient = teammates.find((p) => p.id === recipientId) ?? null;

  async function handleGive(event: React.FormEvent) {
    event.preventDefault();
    if (!recipient) return;

    setIsGiving(true);
    setError(null);
    try {
      await giveCoin(supabase, me.id, recipient.id);
      setRecipientId("");
    } catch (err) {
      const code = coinErrorCode(err);
      setError(
        code === COIN_ERROR_NO_COINS
          ? t("noCoinsToGive")
          : code === COIN_ERROR_RECIPIENT_FULL
            ? t("recipientFull", { name: recipient.name })
            : t("giveError")
      );
    }
    setIsGiving(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <div className="flex items-center gap-2.5">
        <span className="font-display text-lg uppercase tracking-[0.04em] text-text-primary">{t("label")}</span>
        <span className="flex gap-1" aria-hidden="true">
          {Array.from({ length: COINS_MAX }, (_, i) => (
            <span
              key={i}
              className={`h-4 w-4 rounded-full border-2 ${
                i < coins ? "border-accent bg-accent" : "border-[#5a5a5a] bg-transparent"
              }`}
            />
          ))}
        </span>
        <span className="sr-only">{t("count", { count: coins, max: COINS_MAX })}</span>
      </div>

      <p className="text-sm text-text-secondary" aria-live="off">
        {nextCoinMs === null ? t("full") : t("nextCoin", { time: formatCountdown(nextCoinMs) })}
      </p>

      {teammates.length > 0 && (
        <form onSubmit={handleGive} className="flex items-center gap-2">
          <label htmlFor="coin-recipient" className="sr-only">
            {t("giveTo")}
          </label>
          <select
            id="coin-recipient"
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
            className="rounded-lg border-2 border-border bg-bg-primary px-2 py-1 text-sm text-text-primary focus:border-accent"
          >
            <option value="">{t("giveTo")}</option>
            {teammates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!recipient || isGiving || coins < 1}
            className="cursor-pointer rounded-lg border-2 border-text-primary px-3 py-1 text-sm font-bold text-text-primary hover:bg-text-primary hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("give")}
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
