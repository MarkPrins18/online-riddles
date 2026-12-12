"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { SnipperOptions } from "@/types/snippers";
import { submitSnippersSolution } from "@/lib/supabase/snippers";
import { SNIPPERS_FRAGMENT_COUNT } from "@/lib/game/snippers";
import { COIN_ERROR_NO_COINS, coinErrorCode } from "@/lib/game/coins";
import { getErrorMessage } from "@/lib/errors";

/**
 * The solve screen: one of 3 options per fragment, graded in the database.
 * All 6 right wins the round on the spot; anything less costs a coin and
 * only tells you how many were right, not which.
 */
export function SnippersSolvePanel({
  supabase,
  playerId,
  locale,
  options,
  coins,
  onClose,
}: {
  supabase: SupabaseClient<Database>;
  playerId: string;
  locale: string;
  options: SnipperOptions[];
  coins: number;
  onClose: () => void;
}) {
  const [choices, setChoices] = useState<Record<number, number>>({});
  const [result, setResult] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("Snippers");

  const complete = options.length === SNIPPERS_FRAGMENT_COUNT && options.every((o) => choices[o.pos] !== undefined);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!complete) return;

    setIsSubmitting(true);
    setError(null);
    try {
      const ordered = [...options].sort((a, b) => a.pos - b.pos).map((o) => choices[o.pos]);
      setResult(await submitSnippersSolution(supabase, playerId, locale, ordered));
    } catch (err) {
      setError(coinErrorCode(err) === COIN_ERROR_NO_COINS ? t("solveNoCoins") : getErrorMessage(err, t("solveError")));
    }
    setIsSubmitting(false);
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-[10px] border-2 border-border bg-bg-secondary px-5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-xl uppercase text-text-primary">{t("solveHeading")}</h2>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-accent"
        >
          {t("solveBack")}
        </button>
      </div>
      <p className="mt-1 text-sm text-text-secondary">{t("solveHint")}</p>

      <div className="mt-3 flex flex-col gap-4">
        {[...options]
          .sort((a, b) => a.pos - b.pos)
          .map((option) => (
            <fieldset key={option.pos}>
              <legend className="mb-1.5 font-display text-base uppercase text-text-primary">
                {t("solveFragment", { pos: option.pos })}
              </legend>
              <div className="flex flex-col gap-1.5">
                {option.choices.map((choice, index) => {
                  // 📝 cheat card: this one is certainly wrong.
                  const struck = option.struck === index;
                  return (
                    <label
                      key={index}
                      className={`flex items-start gap-2.5 rounded-lg border-2 px-3 py-2 text-base ${
                        struck
                          ? "cursor-not-allowed border-dashed border-border text-text-secondary line-through opacity-60"
                          : choices[option.pos] === index
                            ? "cursor-pointer border-accent text-text-primary"
                            : "cursor-pointer border-border text-text-primary/90"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`fragment-${option.pos}`}
                        className="mt-1 accent-accent"
                        disabled={struck}
                        checked={choices[option.pos] === index}
                        onChange={() => {
                          setChoices((prev) => ({ ...prev, [option.pos]: index }));
                          setResult(null);
                        }}
                      />
                      <span>
                        {struck && <span className="sr-only">{t("solveStruck")} </span>}
                        {choice}
                        {struck && (
                          <span aria-hidden="true" className="ml-1.5 inline-block no-underline">
                            📝
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={!complete || isSubmitting || coins < 1}
          className="cursor-pointer rounded-[10px] border-[3px] border-accent bg-accent px-6 py-[11px] font-display text-[22px] uppercase tracking-[0.03em] text-ink disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("solveSubmit")}
        </button>
        <p className="text-sm text-text-secondary">{coins < 1 ? t("solveNoCoins") : t("solveCost")}</p>
      </div>
      <div aria-live="polite">
        {result !== null && result < SNIPPERS_FRAGMENT_COUNT && (
          <p className="mt-3 font-bold text-danger">{t("solveResult", { count: result, total: SNIPPERS_FRAGMENT_COUNT })}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
