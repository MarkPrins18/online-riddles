"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import { rejectGuess, resolveCase, setFactFound } from "@/lib/supabase/caseFlow";
import { sendHint } from "@/lib/supabase/hints";
import { getErrorMessage } from "@/lib/errors";
import { isQuiet } from "@/lib/game/narrator";
import type { CaseProgress } from "@/types/case";
import type { Guess } from "@/types/guess";
import type { Hint } from "@/types/hint";
import type { Player } from "@/types/player";
import type { Puzzle } from "@/types/puzzle";
import type { Question } from "@/types/question";
import type { Room } from "@/types/room";
import { Button } from "@/components/ui/Button";
import { QuestionCard } from "./QuestionCard";
import { NarratorHintForm } from "./NarratorHintForm";

const HEADING = "font-display text-[22px] uppercase text-text-primary";

/**
 * Everything the storyteller needs, in the order they need it: what waits for
 * an answer first, then the key facts to tick off, then the hints. The full
 * story is one tap away and the reveal is always theirs to give.
 */
export function NarratorDesk({
  supabase,
  room,
  puzzle,
  progress,
  questions,
  guesses,
  hints,
  players,
  me,
  now,
  onSkip,
  isSkipping,
  onProgressChange,
}: {
  supabase: Client;
  room: Room;
  puzzle: Puzzle;
  progress: CaseProgress | null;
  questions: Question[];
  guesses: Guess[];
  hints: Hint[];
  players: Player[];
  me: Player;
  now: number;
  onSkip: () => void;
  isSkipping: boolean;
  onProgressChange: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations("NarratorDesk");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmReveal, setConfirmReveal] = useState(false);
  // Ticks show at once; the server's version replaces them a moment later.
  const [pendingFacts, setPendingFacts] = useState<Record<number, boolean>>({});

  // Leaves the queue the moment it's saved. Otherwise a quick second tap hits
  // the same question again instead of the next one.
  const [justAnswered, setJustAnswered] = useState<Record<string, Question>>({});
  const current = questions.map((q) => (q.answer === null ? (justAnswered[q.id] ?? q) : q));
  const handleAnswered = (question: Question) => setJustAnswered((rows) => ({ ...rows, [question.id]: question }));

  const waiting = current.filter((q) => q.answer === null);
  const answered = current.filter((q) => q.answer !== null).reverse();
  const theories = guesses.filter((g) => g.status === "pending");
  const facts = progress?.puzzleId === puzzle.id ? progress.facts : [];
  const isFound = (f: { position: number; found: boolean }) => pendingFacts[f.position] ?? f.found;
  const core = facts.filter((f) => f.kind === "core");
  const details = facts.filter((f) => f.kind === "detail");
  const foundCore = core.filter(isFound).length;
  const allFound = core.length > 0 && foundCore === core.length;
  const sent = new Set(hints.map((h) => h.text));
  const nextHint = progress?.puzzleId === puzzle.id ? progress.hints.find((h) => !sent.has(h.text)) : undefined;
  const wantsSkip = players.filter((p) => p.wants_skip_puzzle === puzzle.id);
  const quiet = isQuiet({ now, startedAt: room.round_started_at, questions, guesses, hints });

  async function run(key: string, action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
    } finally {
      setBusy(null);
    }
  }

  async function toggleFact(position: number, found: boolean) {
    setPendingFacts((current) => ({ ...current, [position]: found }));
    setError(null);
    try {
      await setFactFound(supabase, room.id, position, found);
      onProgressChange();
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
      setPendingFacts((current) => {
        const next = { ...current };
        delete next[position];
        return next;
      });
    }
  }

  const reveal = (solved: boolean, guessId?: string) =>
    run(guessId ?? "reveal", () => resolveCase(supabase, { roomId: room.id, puzzleId: puzzle.id, solved, guessId, locale }));
  const giveHint = (text: string) =>
    run(text, () => sendHint(supabase, { roomId: room.id, puzzleId: puzzle.id, playerId: me.id, playerName: me.name, text, round: room.round }));

  const factRow = (fact: (typeof facts)[number]) => (
    <li key={fact.position}>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-dashed border-[#3a3a3a] py-2.5 text-base leading-snug">
        <input
          type="checkbox"
          className="h-6 w-6 shrink-0 accent-paper"
          checked={isFound(fact)}
          onChange={(e) => toggleFact(fact.position, e.target.checked)}
        />
        <span className={isFound(fact) ? "font-bold" : ""}>{fact.text}</span>
      </label>
    </li>
  );

  return (
    <div className="flex w-full flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col gap-6">
        {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}

        {wantsSkip.length > 0 && (
          <div className="rounded-[10px] border-2 border-text-primary bg-bg-secondary p-4">
            <p className="text-base font-bold">{t("knownBy", { names: wantsSkip.map((p) => p.name).join(", ") })}</p>
            <Button variant="secondary" className="mt-3" onClick={onSkip} disabled={isSkipping}>
              {isSkipping ? t("skipping") : t("skip")}
            </Button>
          </div>
        )}

        {theories.length > 0 && (
          <section aria-label={t("theories")} className="flex flex-col gap-3">
            {theories.map((theory) => (
              <div key={theory.id} className="rounded-[10px] border-2 border-text-primary bg-bg-secondary p-4">
                <p className="text-sm font-extrabold text-text-secondary">{t("theoryFrom", { name: theory.player_name })}</p>
                <p className="mt-1 text-lg font-bold leading-snug">{theory.text}</p>
                <p className="mt-1.5 text-sm text-text-secondary">{t("theoryHelp")}</p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <Button variant="fact" className="min-h-12" disabled={!!busy} onClick={() => reveal(true, theory.id)}>
                    {busy === theory.id ? t("busy") : t("right")}
                  </Button>
                  <Button variant="danger" className="min-h-12" disabled={!!busy} onClick={() => run(`no-${theory.id}`, () => rejectGuess(supabase, theory.id, locale))}>
                    {t("notYet")}
                  </Button>
                </div>
              </div>
            ))}
          </section>
        )}

        <section>
          <h2 className={HEADING}>{t("questions", { count: waiting.length })}</h2>
          {waiting.length === 0 ? (
            <p className="mt-2 text-base text-text-secondary">
              {questions.length === 0 ? t("noQuestionsYet") : t("allAnswered")}
            </p>
          ) : (
            waiting.map((question) => (
              <QuestionCard key={question.id} supabase={supabase} roomId={room.id} round={room.round} question={question} narrating coinsMode={room.coins_mode} onAnswered={handleAnswered} />
            ))
          )}
          {quiet && waiting.length === 0 && theories.length === 0 && nextHint && (
            <div role="status" className="mt-3 rounded-[10px] border-2 border-dashed border-text-primary/60 p-4">
              <p className="text-base font-bold">{t("quiet")}</p>
              <p className="mt-1 text-base text-text-secondary">{nextHint.text}</p>
              <Button variant="secondary" className="mt-3" disabled={!!busy} onClick={() => giveHint(nextHint.text)}>{t("sendHint")}</Button>
            </div>
          )}
        </section>

        {answered.length > 0 && (
          <details className="rounded-[10px] border-2 border-border bg-bg-secondary px-4 py-3">
            <summary className="min-h-8 cursor-pointer text-base font-bold">{t("answered", { count: answered.length })}</summary>
            {answered.map((question) => (
              <QuestionCard key={question.id} supabase={supabase} roomId={room.id} round={room.round} question={question} narrating coinsMode={room.coins_mode} onAnswered={handleAnswered} />
            ))}
          </details>
        )}
      </div>

      <div className="flex flex-col gap-6">
        <details open className="group rounded-[10px] border-[3px] border-ink bg-paper px-5 py-4 text-ink">
          <summary className="cursor-pointer font-display text-[22px] uppercase">{t("wholeStory")}</summary>
          <p className="mt-2 text-base font-medium leading-relaxed">{puzzle.solution}</p>
        </details>

        {facts.length > 0 && (
          <section>
            <h2 className={HEADING}>{t("facts", { found: foundCore, total: core.length })}</h2>
            <p className="mt-1 text-sm text-text-secondary">{t("factsHelp")}</p>
            <ul className="mt-1">{core.map(factRow)}</ul>
            {details.length > 0 && (
              <>
                <h3 className="mt-4 text-sm font-extrabold text-text-secondary">{t("details")}</h3>
                <ul>{details.map(factRow)}</ul>
              </>
            )}
          </section>
        )}

        <section className={`rounded-[10px] border-2 p-4 ${allFound ? "border-accent" : "border-border"} bg-bg-secondary`}>
          {allFound && <p role="status" className="mb-3 text-base font-bold">{t("allFound")}</p>}
          {confirmReveal && !allFound ? (
            <>
              <p className="text-base font-bold">{t("confirmReveal")}</p>
              <div className="mt-3 flex flex-col gap-2.5">
                <Button className="min-h-12" disabled={!!busy} onClick={() => reveal(true)}>{t("revealSolved")}</Button>
                <Button variant="secondary" className="min-h-12" disabled={!!busy} onClick={() => reveal(false)}>{t("revealUnsolved")}</Button>
                <Button variant="ghost" onClick={() => setConfirmReveal(false)}>{t("cancel")}</Button>
              </div>
            </>
          ) : (
            <Button
              variant={allFound ? "primary" : "secondary"}
              className="min-h-12 w-full text-xl"
              disabled={!!busy}
              onClick={() => (allFound ? reveal(true) : setConfirmReveal(true))}
            >
              {busy === "reveal" ? t("busy") : t("reveal")}
            </Button>
          )}
        </section>

        <section>
          <h2 className={HEADING}>{t("hints")}</h2>
          {progress && progress.hints.length > 0 && (
            <ol className="mt-2 flex flex-col gap-2.5">
              {progress.hints.map((hint, index) => {
                const isSent = sent.has(hint.text);
                return (
                  <li key={hint.position} className="flex items-center justify-between gap-3 border-b border-dashed border-[#3a3a3a] pb-2.5">
                    <span className={`text-base leading-snug ${isSent ? "text-text-secondary" : ""}`}>
                      <span className="font-display text-[#a39b8b]">{index + 1} </span>
                      {hint.text}
                    </span>
                    {isSent ? (
                      <span className="shrink-0 text-sm font-bold text-text-secondary">{t("sent")}</span>
                    ) : (
                      <Button variant="secondary" className="shrink-0" disabled={!!busy} onClick={() => giveHint(hint.text)}>{t("sendHint")}</Button>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <details className="mt-3">
            <summary className="min-h-9 cursor-pointer text-sm font-bold text-text-secondary">{t("ownHint")}</summary>
            <div className="mt-2">
              <NarratorHintForm supabase={supabase} roomId={room.id} puzzleId={puzzle.id} round={room.round} playerId={me.id} playerName={me.name} />
            </div>
          </details>
        </section>

        {wantsSkip.length === 0 && (
          <Button variant="ghost" onClick={onSkip} disabled={isSkipping}>{isSkipping ? t("skipping") : t("skip")}</Button>
        )}
      </div>
    </div>
  );
}
