"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import type { Question } from "@/types/question";
import { askSnippersQuestion, expireSnippersQuestion } from "@/lib/supabase/snippers";
import { secondsUntilExpirable } from "@/lib/game/snippers";
import { COIN_ERROR_NO_COINS, coinErrorCode } from "@/lib/game/coins";
import { getErrorMessage } from "@/lib/errors";

function errorCode(err: unknown): string | null {
  return err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : null;
}

/**
 * Put a question to one player, paying a coin that goes to them when they
 * answer. Only one question may be open at a time; while it is, this shows
 * the wait (and, after the grace period, a way to take it back).
 */
export function SnippersAskForm({
  supabase,
  roomId,
  puzzleId,
  round,
  me,
  others,
  openQuestion,
  now,
}: {
  supabase: SupabaseClient<Database>;
  roomId: string;
  puzzleId: string;
  round: number;
  me: Player;
  /** Everyone I can ask: playing, not me. */
  others: Player[];
  openQuestion: Question | null;
  now: number;
}) {
  const [targetId, setTargetId] = useState("");
  const [text, setText] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("Snippers");

  const target = others.find((p) => p.id === targetId) ?? null;
  const outOfCoins = me.coins < 1;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!target || !text.trim()) return;

    setIsBusy(true);
    setError(null);
    try {
      await askSnippersQuestion(supabase, {
        roomId,
        puzzleId,
        playerId: me.id,
        playerName: me.name,
        targetPlayerId: target.id,
        text: text.trim(),
        round,
      });
      setText("");
    } catch (err) {
      setError(
        coinErrorCode(err) === COIN_ERROR_NO_COINS
          ? t("askNoCoins")
          : errorCode(err) === "SN001"
            ? t("askWaitOpen")
            : getErrorMessage(err, t("askError"))
      );
    }
    setIsBusy(false);
  }

  async function handleTakeBack(question: Question) {
    setIsBusy(true);
    setError(null);
    try {
      await expireSnippersQuestion(supabase, question.id);
    } catch (err) {
      setError(errorCode(err) === "SN002" ? t("takeBackTooSoon") : getErrorMessage(err, t("askError")));
    }
    setIsBusy(false);
  }

  if (openQuestion) {
    const targetName = others.find((p) => p.id === openQuestion.target_player_id)?.name ?? "?";
    const wait = secondsUntilExpirable(openQuestion, now);
    return (
      <div className="rounded-[10px] border-2 border-dashed border-[#5a5a5a] px-4 py-3.5">
        <p className="text-sm font-bold text-text-secondary">{t("waitingFor", { name: targetName })}</p>
        <p className="mt-1 text-base text-text-primary">{openQuestion.text}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-3">
          {wait > 0 ? (
            <p className="text-sm text-text-secondary">{t("takeBackIn", { seconds: wait })}</p>
          ) : (
            <button
              type="button"
              onClick={() => handleTakeBack(openQuestion)}
              disabled={isBusy}
              className="cursor-pointer rounded-lg border-2 border-text-primary px-3 py-1 text-sm font-bold text-text-primary hover:bg-text-primary hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("takeBack")}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="mt-2 text-sm text-danger">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap gap-3">
      <label htmlFor="snippers-target" className="sr-only">
        {t("askTo")}
      </label>
      <select
        id="snippers-target"
        value={targetId}
        onChange={(e) => setTargetId(e.target.value)}
        className="min-w-0 flex-[0_1_200px] rounded-[10px] border-[3px] border-text-primary bg-bg-secondary px-3 py-[13px] text-lg text-text-primary focus:border-accent focus:outline-none"
      >
        <option value="">{t("askTo")}</option>
        {others.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={target ? t("askPlaceholderNamed", { name: target.name }) : t("askPlaceholder")}
        aria-label={t("askAriaLabel")}
        maxLength={140}
        className="min-w-0 flex-[1_1_280px] rounded-[10px] border-[3px] border-text-primary bg-bg-secondary px-4 py-[15px] text-lg text-text-primary placeholder:text-text-secondary/70 focus:border-accent focus:outline-none"
      />
      <button
        type="submit"
        disabled={isBusy || !target || !text.trim() || outOfCoins}
        className={`cursor-pointer rounded-[10px] border-[3px] border-accent bg-accent px-6 py-[11px] font-display text-[22px] uppercase tracking-[0.03em] text-ink disabled:cursor-not-allowed ${outOfCoins ? "opacity-50" : ""}`}
      >
        {t("askSubmit")}
      </button>
      <p className="basis-full text-sm text-text-secondary">{outOfCoins ? t("askNoCoins") : t("askCost")}</p>
      {error && (
        <p role="alert" className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
