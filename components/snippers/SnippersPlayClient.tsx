"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { useGameState } from "@/lib/game/useGameState";
import { useSnippersData } from "@/lib/game/useSnippersData";
import { myOpenQuestion, snippersNextRoundAnchor } from "@/lib/game/snippers";
import { hasMoreRounds, secondsUntilNextRound } from "@/lib/game/rounds";
import { createKickHandler } from "@/lib/game/membership";
import { logCaseOutcome } from "@/lib/supabase/caseLog";
import { updateRoomStatus } from "@/lib/supabase/rooms";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { ClaimHostBanner } from "@/components/ClaimHostBanner";
import { ChatPanel } from "@/components/game/ChatPanel";
import { ChatDrawer } from "@/components/game/ChatDrawer";
import { ChatIconButton } from "@/components/game/ChatIconButton";
import { FinalScoreboard } from "@/components/game/FinalScoreboard";
import { NextRoundCountdown } from "@/components/game/NextRoundCountdown";
import { PlayersDrawer } from "@/components/game/PlayersDrawer";
import { PlayersStrip } from "@/components/game/PlayersStrip";
import { SolutionReveal } from "@/components/game/SolutionReveal";
import { Timer } from "@/components/game/Timer";
import { CoinDots } from "./CoinDots";
import { SnippersAskForm } from "./SnippersAskForm";
import { SnippersAttempts } from "./SnippersAttempts";
import { SnippersHand } from "./SnippersHand";
import { SnippersInbox } from "./SnippersInbox";
import { SnippersLog } from "./SnippersLog";
import { SnippersRevealFragments } from "./SnippersRevealFragments";
import { SnippersSolvePanel } from "./SnippersSolvePanel";
import { SnippersStandings } from "./SnippersStandings";
import { SnippersIntro } from "./SnippersIntro";
import { SnippersCards } from "./SnippersCards";
import { SnippersCardToast } from "./SnippersCardToast";
import { cardCost, secondsFrozen } from "@/lib/game/snippersCards";
import { usePrefersReducedMotion } from "@/lib/a11y/usePrefersReducedMotion";

// The cutting intro only plays for a round that has just started: someone
// refreshing or joining halfway through goes straight to the game.
const INTRO_FRESH_MS = 20 * 1000;

type GameState = ReturnType<typeof useGameState>["state"];

/**
 * The Snippers round: no Verteller. Everyone holds a few secret fragments
 * of the story, buys answers from each other with coins, and races to pick
 * the right version of all six on the solve screen. Shares the room, chat,
 * timer and round flow with the classic game (GamePlayClient decides when
 * a round ends and starts the next one); only the middle is different.
 */
export function SnippersPlayClient({
  supabase,
  state,
  playerId,
  locale,
  now,
  onNextCase,
  isAdvancingRound,
  nextCaseError,
}: {
  supabase: SupabaseClient<Database>;
  state: GameState;
  playerId: string;
  locale: string;
  now: number;
  onNextCase: () => void;
  isAdvancingRound: boolean;
  nextCaseError: string | null;
}) {
  const router = useRouter();
  const t = useTranslations("Snippers");
  const tGame = useTranslations("GamePlayClient");
  const [solveOpen, setSolveOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [chatSeenCount, setChatSeenCount] = useState(() => state.chatMessages.length);
  const [introRoundKey, setIntroRoundKey] = useState<string | null>(null);
  const [introOpen, setIntroOpen] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const [isSkipping, setIsSkipping] = useState(false);
  const [skipError, setSkipError] = useState<string | null>(null);
  // Round the 🤫 card was armed in, so it never carries over to the next one.
  const [whisperRound, setWhisperRound] = useState<string | null>(null);

  // GamePlayClient only renders this once room and puzzle are loaded.
  const room = state.room!;
  const puzzle = state.puzzle!;
  const { players, chatMessages } = state;
  const snippers = useSnippersData(supabase, room, locale, playerId);

  const me = players.find((p) => p.id === playerId);
  const isHost = playerId === room.host_id;
  const isSpectator = me?.is_spectator ?? false;
  const isRevealed = room.status === "revealed" || room.status === "finished";
  const questions = state.questions.filter((q) => q.round === room.round);
  const inbox = questions.filter((q) => q.target_player_id === playerId && q.answer === null);
  const openQuestion = myOpenQuestion(questions, playerId, room.round);
  const others = players.filter((p) => p.id !== playerId && !p.is_spectator);
  const solverName = state.caseLog.find((entry) => entry.round === room.round && entry.outcome === "solved")?.solver_name;
  const unreadChatCount = Math.max(0, chatMessages.length - chatSeenCount);
  const moreRounds = hasMoreRounds(room.round, room.max_rounds);

  // Decide once per round, as soon as my hand is known (the intro needs it
  // to know which pieces fly to me).
  const roundKey = `${room.id}:${room.round}:${puzzle.id}`;
  const whisperArmed = whisperRound === roundKey;
  if (snippers.fragmentsLoaded && introRoundKey !== roundKey) {
    setIntroRoundKey(roundKey);
    setIntroOpen(
      !isRevealed &&
        !reducedMotion &&
        room.round_started_at !== null &&
        now - new Date(room.round_started_at).getTime() < INTRO_FRESH_MS
    );
  }

  // Leaving the solve screen open into the next round would show a stale
  // form over a new hand.
  if (isRevealed && solveOpen) setSolveOpen(false);

  // Host-only way out of a round nobody can crack: it ends like a round
  // whose time ran out — no winner, everyone sees all fragments, then the
  // lie check and the next round as usual.
  async function handleSkipRound() {
    if (isSkipping || !window.confirm(t("skipConfirm"))) return;
    setIsSkipping(true);
    setSkipError(null);
    try {
      await logCaseOutcome(supabase, {
        roomId: room.id,
        round: room.round,
        puzzleTitle: puzzle.title,
        difficulty: puzzle.difficulty,
        outcome: "unsolved",
        solverName: null,
        narratorName: null,
        questionsAsked: questions.length,
      });
      await updateRoomStatus(supabase, room.id, "revealed");
    } catch (err) {
      setSkipError(getErrorMessage(err, t("skipError")));
    }
    setIsSkipping(false);
  }

  const openChat = () => {
    setChatDrawerOpen(true);
    setChatSeenCount(chatMessages.length);
  };

  return (
    <>
      {!isRevealed && (
        <SnippersCardToast live={snippers.latestPlay} players={players} playerId={playerId} now={now} />
      )}

      {introOpen && (
        <SnippersIntro
          key={roundKey}
          title={puzzle.title}
          myPositions={isSpectator ? [] : snippers.fragments.map((f) => f.pos)}
          onDone={() => setIntroOpen(false)}
        />
      )}

      <div className="mb-4 flex w-full max-w-[1220px] flex-col gap-3">
        <ClaimHostBanner
          supabase={supabase}
          roomId={room.id}
          players={players}
          hostId={room.host_id}
          onlinePlayerIds={state.onlinePlayerIds}
          playerId={playerId}
        />
      </div>

      <div className="desk-layout w-full max-w-[1220px]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 [grid-area:status]">
          <h2 className="font-display text-[26px] uppercase leading-none">
            {tGame("caseOf", { round: room.round + 1 })}
            {room.max_rounds > 0 && (
              <span className="text-[#8c8578]"> {tGame("caseOfTotal", { total: room.max_rounds })}</span>
            )}
          </h2>
          <span className="rounded-md border-2 border-[#3a3a3a] px-2.5 py-0.5 text-[13px] font-extrabold tracking-[0.14em] text-[#cfc7b5]">
            {room.code}
          </span>
          <span className="text-sm font-bold text-accent">{t("modeLabel")}</span>
          {isSpectator && <span className="text-sm font-bold text-text-secondary">{tGame("spectator")}</span>}
          <span className="flex-1" />
          <div className="flex flex-wrap items-center gap-3">
            {me && !isSpectator && <CoinDots coins={me.coins} />}
            <div className="xl:hidden" data-snippers-players>
              <PlayersStrip players={players} narratorId={null} onOpen={() => setPlayersOpen(true)} />
            </div>
            {room.round_started_at && (
              <Timer startedAt={room.round_started_at} now={now} durationSeconds={room.round_duration_seconds} />
            )}
          </div>
          {isHost && !isRevealed && (
            <div className="flex basis-full flex-wrap items-center justify-end gap-3">
              {skipError && (
                <p role="alert" className="text-sm text-danger">
                  {skipError}
                </p>
              )}
              <button
                type="button"
                onClick={handleSkipRound}
                disabled={isSkipping}
                className="cursor-pointer text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-danger disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSkipping ? t("skipping") : t("skipRound")}
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-4 [grid-area:vast] sm:gap-5">
          <div className="rounded-md border-2 border-border bg-bg-secondary px-5 py-5 text-text-primary sm:px-[30px] sm:py-[26px]">
            <p className="text-sm font-extrabold text-text-secondary">
              {t("dossierLabel")}
              {puzzle.category && ` · ${puzzle.category}`}
            </p>
            <h1 className="mt-2 font-display text-[32px] uppercase leading-[0.95] sm:text-[46px]">{puzzle.title}</h1>
            <p className="mt-3 max-w-[40em] text-base leading-[1.6] text-text-primary/90 sm:text-lg">
              {puzzle.scenario}
            </p>
          </div>

          {!isRevealed && (
            <div className="flex justify-end xl:hidden">
              <ChatIconButton onClick={openChat} unreadCount={unreadChatCount} />
            </div>
          )}

          {snippers.error && (
            <p role="alert" className="text-sm text-danger">
              {snippers.error}
            </p>
          )}

          {isRevealed ? (
            <>
              <SolutionReveal supabase={supabase} puzzle={puzzle} solverName={solverName ?? undefined} />
              <SnippersRevealFragments fragments={snippers.fragments} players={players} />
            </>
          ) : isSpectator || !me ? (
            <Card>
              <p className="text-sm text-text-secondary">{tGame("spectatorWaiting")}</p>
            </Card>
          ) : (
            <>
              <SnippersInbox supabase={supabase} questions={inbox} />
              {solveOpen ? (
                <SnippersSolvePanel
                  supabase={supabase}
                  playerId={playerId}
                  locale={locale}
                  options={snippers.options}
                  coins={me.coins}
                  onClose={() => setSolveOpen(false)}
                />
              ) : (
                <>
                  <SnippersHand
                    fragments={snippers.fragments}
                    loaded={snippers.fragmentsLoaded}
                    playerId={playerId}
                    players={players}
                  />
                  <section aria-labelledby="snippers-ask-heading" className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h2 id="snippers-ask-heading" className="font-display text-xl uppercase text-text-primary">
                        {t("askHeading")}
                      </h2>
                      <button
                        type="button"
                        onClick={() => setSolveOpen(true)}
                        className="cursor-pointer text-sm font-bold text-accent underline underline-offset-2"
                      >
                        {t("solveOpen")}
                      </button>
                    </div>
                    <SnippersAskForm
                      supabase={supabase}
                      roomId={room.id}
                      puzzleId={puzzle.id}
                      round={room.round}
                      me={me}
                      others={others}
                      openQuestion={openQuestion}
                      now={now}
                      whisperArmed={whisperArmed}
                      whisperCost={cardCost(snippers.hand, "whisper") + 1}
                      onWhisperDone={() => setWhisperRound(null)}
                      frozenSeconds={secondsFrozen(snippers.plays, playerId, now)}
                    />
                  </section>
                  <SnippersCards
                    supabase={supabase}
                    me={me}
                    others={others}
                    hand={snippers.hand}
                    plays={snippers.plays}
                    whisperArmed={whisperArmed}
                    canWhisper={!openQuestion}
                    onToggleWhisper={() => setWhisperRound(whisperArmed ? null : roundKey)}
                    onPlayed={snippers.refreshCards}
                  />
                </>
              )}
            </>
          )}
        </div>

        <div className="flex min-h-0 flex-col overflow-y-auto [grid-area:main] lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] xl:static xl:max-h-none xl:overflow-visible">
          <section
            aria-labelledby="snippers-log-heading"
            className="flex flex-col gap-4 rounded-[10px] border-2 border-border bg-bg-secondary px-5 pb-2 pt-5"
          >
            <h2 id="snippers-log-heading" className="font-display text-[22px] uppercase text-text-primary">
              {t("logHeading", { count: questions.length })}
            </h2>
            <SnippersLog
              supabase={supabase}
              questions={questions}
              players={players}
              playerId={playerId}
              isRevealed={isRevealed}
              canFlag={!isSpectator && !!me}
              flags={snippers.flags}
              plays={snippers.plays}
            />
            <SnippersAttempts attempts={snippers.attempts} players={players} />
          </section>
        </div>

        <aside className="hidden flex-col gap-5 [grid-area:aside] xl:sticky xl:top-6 xl:flex xl:max-h-[calc(100vh-3rem)]">
          <SnippersStandings players={players} playerId={playerId} />
          <ChatPanel
            supabase={supabase}
            roomId={room.id}
            playerId={playerId}
            playerName={me?.name ?? ""}
            chatMessages={chatMessages}
            chatReactions={state.chatReactions}
            narrating={false}
            className="min-h-0"
          />
        </aside>

        {isRevealed && moreRounds && isHost && (
          <div className="[grid-area:footer]">
            <Card>
              {nextCaseError && <p className="mb-3 text-sm text-danger">{nextCaseError}</p>}
              <Button className="w-full" onClick={onNextCase} disabled={isAdvancingRound}>
                {tGame("nextCase")}
              </Button>
            </Card>
          </div>
        )}
      </div>

      {isRevealed && moreRounds && room.revealed_at && (
        <NextRoundCountdown
          seconds={secondsUntilNextRound(snippersNextRoundAnchor(room.revealed_at), now) ?? 0}
          heading={t("countdownLieCheck")}
          action={
            isHost ? { label: tGame("nextCase"), onClick: onNextCase, disabled: isAdvancingRound } : undefined
          }
        />
      )}

      {isRevealed && !moreRounds && (
        <Dialog>
          <FinalScoreboard
            supabase={supabase}
            room={room}
            players={players}
            isHost={isHost}
            playerName={me?.name ?? ""}
            onPlayAnotherRound={onNextCase}
            isAdvancing={isAdvancingRound}
            onNewGame={() => router.push("/")}
          />
          {isHost && nextCaseError && <p className="mt-2 text-sm text-danger">{nextCaseError}</p>}
        </Dialog>
      )}

      {playersOpen && (
        <PlayersDrawer
          supabase={supabase}
          roomId={room.id}
          roomCode={room.code}
          playerId={playerId}
          players={players}
          caseLog={state.caseLog}
          isHost={isHost}
          isRevealed={isRevealed}
          narratorId={null}
          onlinePlayerIds={state.onlinePlayerIds}
          onKick={isHost ? createKickHandler(supabase, players) : undefined}
          onClose={() => setPlayersOpen(false)}
        />
      )}

      {chatDrawerOpen && (
        <ChatDrawer
          supabase={supabase}
          roomId={room.id}
          playerId={playerId}
          playerName={me?.name ?? ""}
          chatMessages={chatMessages}
          chatReactions={state.chatReactions}
          narrating={false}
          onClose={() => {
            setChatDrawerOpen(false);
            setChatSeenCount(chatMessages.length);
          }}
        />
      )}
    </>
  );
}
