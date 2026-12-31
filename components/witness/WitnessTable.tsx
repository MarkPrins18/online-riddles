"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import type { GameState } from "@/lib/game/reducer";
import type { WitnessState } from "@/types/case";
import type { Player } from "@/types/player";
import type { Puzzle } from "@/types/puzzle";
import type { Room } from "@/types/room";
import { resolveCase } from "@/lib/supabase/caseFlow";
import { castWitnessVote, replaceWitness, submitWitnessTheory, takeWitnessHint, type WitnessResult } from "@/lib/supabase/witness";
import { readyToSubmit, tallyQuestion, votesNeeded } from "@/lib/game/witness";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";
import { CaseDossier } from "@/components/game/CaseDossier";
import { PlayFrame } from "@/components/game/PlayFrame";
import { TimeUpBar } from "@/components/game/TimeUpBar";

const HEADING = "font-display text-[22px] uppercase text-text-primary";
const MAX_ATTEMPTS = 2;

/**
 * Witness mode. Your own statements are the loudest thing on the screen, the
 * three questions the group has to answer sit below, and everything in
 * between happens out loud (or in the chat). The app never says what others
 * know, only who to ask.
 */
export function WitnessTable({
  supabase,
  gameState,
  room,
  puzzle,
  me,
  witness,
  failed,
  onRefresh,
  now,
  isLive,
  onSkip,
  isBusy,
  error,
}: {
  supabase: Client;
  gameState: GameState;
  room: Room;
  puzzle: Puzzle;
  me: Player;
  witness: WitnessState | null;
  failed: boolean;
  onRefresh: () => Promise<void>;
  now: number;
  isLive: boolean;
  onSkip: () => void;
  isBusy: boolean;
  error: string | null;
}) {
  const locale = useLocale();
  const t = useTranslations("Witness");
  const tGame = useTranslations("GamePlayClient");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<WitnessResult | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  // Your choice shows at once; the server's version replaces it.
  const [optimistic, setOptimistic] = useState<Record<number, number>>({});
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);

  const isHost = me.id === room.host_id;
  const active = gameState.players.filter((p) => !p.is_spectator);
  const nameOf = (id: string) => gameState.players.find((p) => p.id === id)?.name ?? "?";
  const state = witness?.puzzleId === puzzle.id ? witness : null;
  const mine = state?.statements.filter((s) => s.text !== null) ?? [];
  const others = state?.statements.filter((s) => s.text === null) ?? [];
  const missing = active.filter((p) => p.id !== me.id && !gameState.onlinePlayerIds.has(p.id));
  const needed = votesNeeded(active.length);
  const ready = state ? readyToSubmit(state, active.length) : false;

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setLocalError(null);
    try {
      await action();
      await onRefresh();
    } catch (err) {
      setLocalError(getErrorMessage(err, t("error")));
    } finally {
      setBusy(false);
    }
  }

  async function vote(position: number, choice: number) {
    setOptimistic((current) => ({ ...current, [position]: choice }));
    setNotice(null);
    setLocalError(null);
    try {
      await castWitnessVote(supabase, room.id, position, choice);
      await onRefresh();
    } catch (err) {
      setLocalError(getErrorMessage(err, t("error")));
      setOptimistic((current) => {
        const next = { ...current };
        delete next[position];
        return next;
      });
    }
  }

  return (
    <PlayFrame
      supabase={supabase}
      state={gameState}
      room={room}
      me={me}
      now={now}
      isLive={isLive}
      narrating={false}
      roleLabel={me.is_spectator ? tGame("spectator") : t("mode")}
    >
      <TimeUpBar supabase={supabase} room={room} puzzleId={puzzle.id} now={now} canDecide={isHost} narratorName={null} />
      {(error || localError) && <p role="alert" className="text-sm font-bold text-danger">{error ?? localError}</p>}

      <CaseDossier
        key={puzzle.id}
        title={puzzle.title}
        scenario={puzzle.scenario}
        label={t("case")}
        isRepeat={room.case_is_repeat}
        startedAt={room.round_started_at}
        now={now}
      />

      {!state ? (
        <div className="flex flex-col items-start gap-3">
          <p role="status" className="text-base text-text-secondary">{failed ? t("loadFailed") : t("loading")}</p>
          {failed && <Button variant="secondary" onClick={onRefresh}>{t("retry")}</Button>}
        </div>
      ) : (
        <>
          {me.is_spectator ? (
            <p className="text-base font-bold text-text-secondary">{t("spectator")}</p>
          ) : (
            <section aria-labelledby="my-statements">
              <h2 id="my-statements" className={HEADING}>{t("yours", { count: mine.length })}</h2>
              <p className="mt-1 text-base text-text-secondary">{t("howTo")}</p>
              <ul className="mt-3 grid gap-3 md:grid-cols-2">
                {mine.map((statement) => (
                  <li key={statement.position} className="rounded-[10px] border-[3px] border-ink bg-paper p-5 text-ink">
                    <p className="font-display text-xl uppercase">{statement.role}</p>
                    <p className="mt-2 text-lg font-medium leading-relaxed">“{statement.text}”</p>
                    {statement.holders.length > 1 && (
                      <p className="mt-2 text-sm font-bold text-ink/75">
                        {t("shared", { names: statement.holders.filter((id) => id !== me.id).map(nameOf).join(", ") })}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {others.length > 0 && (
            <section>
              <h2 className={HEADING}>{t("askAround")}</h2>
              <ul className="mt-2 flex flex-wrap gap-2">
                {others.map((statement) => (
                  <li key={statement.position} className="rounded-md border-2 border-border bg-bg-secondary px-3 py-1.5 text-base">
                    <span className="font-bold">{statement.role}</span>{" "}
                    <span className="text-text-secondary">{statement.holders.map(nameOf).join(", ")}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {isHost && missing.length > 0 && active.length > 2 && (
            <div className="rounded-[10px] border-2 border-text-primary bg-bg-secondary p-4">
              {missing.map((player) => (
                <div key={player.id} className="flex flex-wrap items-center justify-between gap-3 py-1">
                  <p className="text-base font-bold">{t("missing", { name: player.name })}</p>
                  <Button variant="secondary" disabled={busy} onClick={() => run(() => replaceWitness(supabase, room.id, player.id))}>{t("passOn")}</Button>
                </div>
              ))}
            </div>
          )}

          <section aria-labelledby="theory" className="rounded-[10px] border-2 border-border bg-bg-secondary p-5 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="theory" className={HEADING}>{t("theory")}</h2>
              <p className="text-sm font-bold text-text-secondary">{t("attemptsLeft", { count: MAX_ATTEMPTS - room.witness_attempts })}</p>
            </div>
            <p className="mt-1 text-base text-text-secondary">{t("theoryHelp")}</p>

            <div className="mt-5 flex flex-col gap-7">
              {state.questions.map((question) => {
                const tally = tallyQuestion(state, question.position, me.id);
                const choice = optimistic[question.position] ?? tally.mine;
                return (
                  <fieldset key={question.position} disabled={me.is_spectator}>
                    <legend className="text-lg font-bold leading-snug">{question.prompt}</legend>
                    <div className="mt-3 grid gap-2.5 md:grid-cols-2">
                      {question.options.map((option, index) => (
                        <label
                          key={index}
                          className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 px-4 py-3 text-base leading-snug ${
                            choice === index ? "border-accent" : "border-border hover:border-text-secondary"
                          }`}
                        >
                          <input
                            type="radio"
                            name={`theory-${question.position}`}
                            className="h-5 w-5 shrink-0 accent-accent"
                            checked={choice === index}
                            onChange={() => vote(question.position, index)}
                          />
                          <span className="min-w-0 flex-1">{option}</span>
                          {tally.counts && tally.counts[index] > 0 && (
                            <span className="shrink-0 rounded-full bg-border px-2.5 py-0.5 text-sm font-extrabold tabular-nums">
                              <span className="sr-only">{t("votes")} </span>
                              {tally.counts[index]}
                            </span>
                          )}
                        </label>
                      ))}
                    </div>
                    <p className="mt-2 text-sm text-text-secondary">
                      {tally.voted < needed ? t("voted", { count: tally.voted, needed }) : tally.counts && tally.leading === null ? t("tied") : t("votedEnough", { count: tally.voted })}
                    </p>
                  </fieldset>
                );
              })}
            </div>

            <div aria-live="polite">
              {notice && notice !== "solved" && notice !== "closed" && (
                <p className={`mt-5 border-l-4 pl-3 text-base font-bold ${notice === "wrong" ? "border-danger" : "border-text-primary"}`}>{t(`result_${notice}`)}</p>
              )}
              {!notice && room.witness_attempts > 0 && (
                <p className="mt-5 border-l-4 border-danger pl-3 text-base font-bold">{t("result_wrong")}</p>
              )}
            </div>

            {!me.is_spectator && (
              <Button
                className="mt-5 min-h-12 w-full text-xl"
                disabled={busy || !ready}
                onClick={() => run(async () => setNotice(await submitWitnessTheory(supabase, room.id, locale)))}
              >
                {ready ? t("submit") : t("notReady")}
              </Button>
            )}
          </section>

          <section>
            {state.hints.map((hint, index) => (
              <p key={index} className="mb-3 rounded-[10px] border-2 border-dashed border-text-primary/60 p-4 text-base font-medium leading-snug">
                <span className="block text-sm font-extrabold text-text-secondary">{t("hint", { number: index + 1 })}</span>
                {hint}
              </p>
            ))}
            <div className="flex flex-wrap gap-3">
              {state.hintsLeft > 0 && !me.is_spectator && (
                <Button variant="secondary" disabled={busy} onClick={() => run(() => takeWitnessHint(supabase, room.id))}>{t("takeHint")}</Button>
              )}
              {isHost && (
                <>
                  <Button variant="ghost" disabled={isBusy} onClick={onSkip}>{t("skip")}</Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      confirmGiveUp
                        ? run(() => resolveCase(supabase, { roomId: room.id, puzzleId: puzzle.id, solved: false, locale }))
                        : setConfirmGiveUp(true)
                    }
                  >
                    {confirmGiveUp ? t("giveUpConfirm") : t("giveUp")}
                  </Button>
                </>
              )}
            </div>
          </section>
        </>
      )}
    </PlayFrame>
  );
}
