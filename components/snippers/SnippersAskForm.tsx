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
import {
  SNIPPERS_ERROR_CARD_PLAYED,
  SNIPPERS_ERROR_FROZEN,
  snippersErrorCode as errorCode,
} from "@/lib/game/snippersCards";
import { getErrorMessage } from "@/lib/errors";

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
  whisperArmed,
  whisperCost,
  onWhisperDone,
  frozenSeconds,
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
  /** 🤫 card armed: the next question is a whisper. */
  whisperArmed: boolean;
  /** Coins a whisper takes in total: the card (0 if free) plus the question's own coin. */
  whisperCost: number;
  /** Disarm the whisper (sent, or cancelled). */
  onWhisperDone: () => void;
  /** Seconds left of a 🧊 freeze on me (0 = not frozen). */
  frozenSeconds: number;
}) {
  const [targetId, setTargetId] = useState("");
  const [text, setText] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("Snippers");

  const target = others.find((p) => p.id === targetId) ?? null;
  const outOfCoins = me.coins < (whisperArmed ? whisperCost : 1);
  const frozen = frozenSeconds > 0;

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
        isWhisper: whisperArmed,
      });
      setText("");
      if (whisperArmed) onWhisperDone();
    } catch (err) {
      const code = errorCode(err);
      setError(
        coinErrorCode(err) === COIN_ERROR_NO_COINS
          ? t("askNoCoins")
          : code === "SN001"
            ? t("askWaitOpen")
            : code === SNIPPERS_ERROR_FROZEN
              ? t("askFrozenError")
              : code === SNIPPERS_ERROR_CARD_PLAYED
                ? t("cardAlreadyPlayed")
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
        <p className="text-sm font-bold text-text-secondary">
          {openQuestion.is_whisper && <span aria-hidden="true">🤫 </span>}
          {t("waitingFor", { name: targetName })}
        </p>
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
      {frozen && (
        <p role="status" className="basis-full rounded-lg border-2 border-[#7cc4e8] px-3 py-2 font-bold text-[#7cc4e8]">
          {t("askFrozen", { seconds: frozenSeconds })}
        </p>
      )}
      {whisperArmed && (
        <div className="flex basis-full flex-wrap items-center gap-3 rounded-lg border-2 border-dashed border-accent px-3 py-2">
          <p className="text-sm font-bold text-accent">{t("whisperArmed")}</p>
          <button
            type="button"
            onClick={onWhisperDone}
            className="cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2"
          >
            {t("cardCancel")}
          </button>
        </div>
      )}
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
        disabled={isBusy || !target || !text.trim() || outOfCoins || frozen}
        className={`cursor-pointer rounded-[10px] border-[3px] border-accent bg-accent px-6 py-[11px] font-display text-[22px] uppercase tracking-[0.03em] text-ink disabled:cursor-not-allowed ${outOfCoins || frozen ? "opacity-50" : ""}`}
      >
        {whisperArmed ? t("askWhisperSubmit", { count: whisperCost }) : t("askSubmit")}
      </button>
      <p className="basis-full text-sm text-text-secondary">
        {outOfCoins ? t("askNoCoins") : whisperArmed ? t("askWhisperCost") : t("askCost")}
      </p>
      {error && (
        <p role="alert" className="basis-full text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
