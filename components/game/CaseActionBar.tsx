"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Guess } from "@/types/guess";
import type { Player } from "@/types/player";
import { coinBalanceFromPlayer, settleCoins } from "@/lib/game/coins";
import { CoinPurse } from "./CoinPurse";
import { QuestionForm } from "./QuestionForm";
import { GuessForm } from "./GuessForm";
import { MyGuessFeedback } from "./MyGuessFeedback";

const SWITCH_BUTTON =
  "cursor-pointer rounded-[10px] border-[3px] px-6 py-[11px] font-display text-[22px] uppercase tracking-[0.03em]";

/**
 * The rader's one action row: ask a yes/no question, or — via "Ik weet
 * het!" — switch the same row to submitting a solution. One input at a
 * time keeps the screen to a single obvious thing to do.
 */
export function CaseActionBar({
  supabase,
  roomId,
  puzzleId,
  playerId,
  playerName,
  round,
  guesses,
  showExamples = false,
  coins,
}: {
  supabase: SupabaseClient<Database>;
  roomId: string;
  puzzleId: string;
  playerId: string;
  playerName: string;
  round: number;
  guesses: Guess[];
  /** Before the first question: a few openers for whoever doesn't know where to begin. */
  showExamples?: boolean;
  /** Set in coins mode: my own row, who I can give a coin to, and the shared clock. */
  coins?: { me: Player; teammates: Player[]; now: number };
}) {
  const [mode, setMode] = useState<"ask" | "solve">("ask");
  const t = useTranslations("GamePlayClient");
  const formProps = { supabase, roomId, puzzleId, playerId, playerName };
  const outOfCoins = coins ? settleCoins(coinBalanceFromPlayer(coins.me), coins.now).coins < 1 : false;

  return (
    <div className="flex flex-col gap-2">
      {coins && <CoinPurse supabase={supabase} me={coins.me} teammates={coins.teammates} now={coins.now} />}
      {mode === "ask" ? (
        <QuestionForm
          {...formProps}
          round={round}
          variant="bar"
          outOfCoins={outOfCoins}
          trailing={
            <button
              type="button"
              onClick={() => setMode("solve")}
              className={`${SWITCH_BUTTON} border-text-primary bg-transparent text-text-primary hover:bg-text-primary hover:text-ink`}
            >
              {t("iKnowIt")}
            </button>
          }
        />
      ) : (
        <GuessForm
          {...formProps}
          variant="bar"
          trailing={
            <button
              type="button"
              onClick={() => setMode("ask")}
              className={`${SWITCH_BUTTON} border-text-primary bg-transparent text-text-primary hover:bg-text-primary hover:text-ink`}
            >
              {t("backToQuestions")}
            </button>
          }
        />
      )}
      {showExamples && mode === "ask" && (
        <p className="text-sm text-text-secondary">
          {t("exampleQuestions")}
        </p>
      )}
      <MyGuessFeedback guesses={guesses} playerId={playerId} />
    </div>
  );
}
