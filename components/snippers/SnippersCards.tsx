"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import type { SnipperCard, SnipperCardHand, SnipperCardPlay } from "@/types/snippers";
import { playSnippersCard } from "@/lib/supabase/snippers";
import {
  SNIPPER_CARDS,
  SNIPPER_CARD_EMOJI,
  SNIPPERS_ERROR_CARD_PLAYED,
  SNIPPERS_ERROR_NOTHING_TO_STEAL,
  canAffordCard,
  cardCost,
  hasPlayedCard,
  isFreeCard,
  snippersErrorCode,
} from "@/lib/game/snippersCards";
import { COIN_ERROR_NO_COINS } from "@/lib/game/coins";
import { getErrorMessage } from "@/lib/errors";

type ActiveCard = Exclude<SnipperCard, "whisper">;

/**
 * The four chaos cards. Each can be played once per round; one of them is
 * free this round (dealt by the database). Whisper isn't played here
 * directly: it arms the ask form, and is paid when the question goes out.
 */
export function SnippersCards({
  supabase,
  me,
  others,
  hand,
  plays,
  whisperArmed,
  canWhisper,
  onToggleWhisper,
  onPlayed,
}: {
  supabase: SupabaseClient<Database>;
  me: Player;
  /** Everyone I can target: playing, not me. */
  others: Player[];
  hand: SnipperCardHand | null;
  plays: SnipperCardPlay[];
  whisperArmed: boolean;
  /** False while I have a question open (a whisper is a question). */
  canWhisper: boolean;
  onToggleWhisper: () => void;
  onPlayed: () => void;
}) {
  const t = useTranslations("Snippers");
  const [pending, setPending] = useState<ActiveCard | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function play(card: ActiveCard, targetId?: string) {
    setIsBusy(true);
    setError(null);
    try {
      await playSnippersCard(supabase, me.id, card, targetId);
      setPending(null);
      onPlayed();
    } catch (err) {
      const code = snippersErrorCode(err);
      setError(
        code === COIN_ERROR_NO_COINS
          ? t("cardNoCoins")
          : code === SNIPPERS_ERROR_CARD_PLAYED
            ? t("cardAlreadyPlayed")
            : code === SNIPPERS_ERROR_NOTHING_TO_STEAL
              ? t("cardNothingToSteal")
              : getErrorMessage(err, t("cardError"))
      );
    }
    setIsBusy(false);
  }

  function handleClick(card: SnipperCard) {
    setError(null);
    if (card === "whisper") {
      setPending(null);
      onToggleWhisper();
      return;
    }
    setPending((current) => (current === card ? null : card));
  }

  return (
    <section aria-labelledby="snippers-cards-heading" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="snippers-cards-heading" className="font-display text-xl uppercase text-text-primary">
          {t("cardsHeading")}
        </h2>
        <p className="text-sm text-text-secondary">{t("cardsHint")}</p>
      </div>

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SNIPPER_CARDS.map((card) => {
          const played = hasPlayedCard(plays, me.id, card);
          const free = isFreeCard(hand, card);
          const affordable = canAffordCard(me.coins, hand, card);
          const selected = card === "whisper" ? whisperArmed : pending === card;
          const disabled = played || isBusy || !affordable || (card === "whisper" && !canWhisper && !whisperArmed);
          return (
            <li key={card}>
              <button
                type="button"
                onClick={() => handleClick(card)}
                disabled={disabled}
                aria-pressed={selected}
                className={`relative flex h-full w-full cursor-pointer flex-col items-start gap-1 rounded-[10px] border-[3px] px-3 py-2.5 text-left transition-transform disabled:cursor-not-allowed ${
                  selected
                    ? "-rotate-1 border-accent bg-accent/15"
                    : free && !played
                      ? "border-paper bg-bg-secondary hover:-rotate-1"
                      : "border-border bg-bg-secondary hover:-rotate-1"
                } ${played || (!affordable && !selected) ? "opacity-45" : ""}`}
              >
                {free && !played && (
                  <span className="absolute -right-2 -top-2.5 rotate-6 rounded-md bg-paper px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.08em] text-ink">
                    {t("cardFree")}
                  </span>
                )}
                <span aria-hidden="true" className="text-[26px] leading-none">
                  {SNIPPER_CARD_EMOJI[card]}
                </span>
                <span className="font-display text-base uppercase leading-tight text-text-primary">
                  {t(`card_${card}`)}
                </span>
                <span className="text-[13px] leading-snug text-text-secondary">{t(`card_${card}_desc`)}</span>
                <span className="mt-auto pt-1 text-[13px] font-extrabold text-accent">
                  {played
                    ? t("cardPlayed")
                    : free
                      ? t("cardFreePrice")
                      : t("cardPrice", { count: cardCost(hand, card) })}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {pending && (
        <div className="rounded-[10px] border-2 border-dashed border-accent px-4 py-3">
          {pending === "cheat" ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-text-primary">{t("cardCheatConfirm")}</p>
              <button
                type="button"
                onClick={() => play("cheat")}
                disabled={isBusy}
                className="cursor-pointer rounded-lg border-2 border-accent bg-accent px-3 py-1 text-sm font-bold text-ink disabled:opacity-50"
              >
                {t("cardPlay")}
              </button>
            </div>
          ) : (
            <>
              <p className="text-sm text-text-primary">
                {pending === "burglary" ? t("cardPickBurglary") : t("cardPickFreeze")}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {others.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => play(pending, p.id)}
                    disabled={isBusy}
                    className="cursor-pointer rounded-lg border-2 border-text-primary px-3 py-1 text-sm font-bold text-text-primary hover:bg-text-primary hover:text-ink disabled:opacity-50"
                  >
                    {SNIPPER_CARD_EMOJI[pending]} {p.name}
                  </button>
                ))}
              </div>
            </>
          )}
          <button
            type="button"
            onClick={() => setPending(null)}
            className="mt-2 cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2"
          >
            {t("cardCancel")}
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
