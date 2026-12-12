"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useGameState } from "@/lib/game/useGameState";
import { getStoredPlayerId } from "@/lib/session";
import { getRandomPuzzle } from "@/lib/supabase/puzzles";
import { setNarrator, claimNarrator } from "@/lib/supabase/players";
import { setRoomPuzzle, advanceRoomRound, updateRoomStatus } from "@/lib/supabase/rooms";
import { assignSaboteur, closeAccusationVote } from "@/lib/supabase/roundSecrets";
import { pickNextNarrator, isNarrator, pickSaboteur, canAssignSaboteur } from "@/lib/game/roles";
import {
  isAccusationTimeUp,
  nextRoundCountdownAnchor,
  secondsUntilAccusationCloses,
} from "@/lib/game/accusation";
import { createKickHandler, pickRandomOnlineCandidate } from "@/lib/game/membership";
import {
  nextRoundNumber,
  hasMoreRounds,
  isRoundTimeUp,
  isNextRoundTimeUp,
  secondsUntilNextRound,
} from "@/lib/game/rounds";
import { targetDifficultyForRound } from "@/lib/game/difficulty";
import { useNowTick } from "@/lib/game/useNowTick";
import { getErrorMessage } from "@/lib/errors";
import { logCaseOutcome } from "@/lib/supabase/caseLog";
import { pinQuestion } from "@/lib/supabase/board";
import { Card } from "@/components/ui/Card";
import { CaseActionBar } from "./CaseActionBar";
import { PlayersPanel } from "./PlayersPanel";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Tabs } from "@/components/ui/Tabs";
import { InterrogationLog } from "./InterrogationLog";
import { CluesList } from "./CluesList";
import { ChatPanel } from "./ChatPanel";
import { ChatDrawer } from "./ChatDrawer";
import { NarratorCaseDrawer } from "./NarratorCaseDrawer";
import { NarratorBriefingScreen } from "./NarratorBriefingScreen";
import { SaboteurBriefingScreen } from "./SaboteurBriefingScreen";
import { AccusationPanel } from "./AccusationPanel";
import { AccusationReveal } from "./AccusationReveal";
import { ChatIconButton } from "./ChatIconButton";
import { ClaimHostBanner } from "@/components/ClaimHostBanner";
import { NarratorInbox } from "./NarratorInbox";
import { NarratorArchive } from "./NarratorArchive";
import { CorkboardButton } from "./CorkboardButton";
import { CorkboardOverlay } from "./CorkboardOverlay";
import { NextRoundCountdown } from "./NextRoundCountdown";
import { HintSnackbar } from "./HintSnackbar";
import { NarratorTensionPanel } from "./NarratorTensionPanel";
import { FinalScoreboard } from "./FinalScoreboard";
import { GameOverScreen } from "./GameOverScreen";
import { TeamLivesDisplay } from "./TeamLivesDisplay";
import { PlayersDrawer } from "./PlayersDrawer";
import { PlayersStrip } from "./PlayersStrip";
import { SolutionReveal } from "./SolutionReveal";
import { Timer } from "./Timer";
import { SnippersPlayClient } from "@/components/snippers/SnippersPlayClient";
import { snippersNextRoundAnchor } from "@/lib/game/snippers";
import { startSnippersRound } from "@/lib/supabase/snippers";
import { TypewriterText } from "@/components/motion/TypewriterText";

// A case counts as "just arrived" (so its scenario gets the typewriter) for
// this long after its round started — past that, a refresh shows it at once.
const TYPEWRITER_FRESH_MS = 45 * 1000;

// How long the Verteller must be continuously offline (per Presence) before
// the game reassigns the role automatically — long enough that a closed
// laptop lid or a brief refresh doesn't trigger a handoff nobody wanted.
const NARRATOR_OFFLINE_TIMEOUT_MS = 2 * 60 * 1000;

export function GamePlayClient({ code }: { code: string }) {
  const [playerId] = useState(() => getStoredPlayerId(code));
  const locale = useLocale();
  const { state, supabase } = useGameState(code, playerId, locale);
  const router = useRouter();
  const now = useNowTick();
  const t = useTranslations("GamePlayClient");
  const [nextCaseError, setNextCaseError] = useState<string | null>(null);
  const [isSkippingPuzzle, setIsSkippingPuzzle] = useState(false);
  const [skipPuzzleError, setSkipPuzzleError] = useState<string | null>(null);
  const [corkboardOpen, setCorkboardOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [caseDrawerOpen, setCaseDrawerOpen] = useState(false);
  // The Verteller hasn't seen this puzzle's solution before (it's assigned
  // at random) — the briefing screen is a required first read, not
  // optional reference material, so it's tracked separately from the
  // on-demand NarratorCaseDrawer above. "Last acknowledged puzzle id"
  // rather than a boolean: a mid-round narrator handoff still needs its
  // own briefing even though the puzzle itself didn't change state.
  const [briefingSeenPuzzleId, setBriefingSeenPuzzleId] = useState<string | undefined>(undefined);
  // Same "required first read" pattern as briefingSeenPuzzleId, for the
  // saboteur's own private briefing.
  const [saboteurBriefingSeenPuzzleId, setSaboteurBriefingSeenPuzzleId] = useState<
    string | undefined
  >(undefined);
  // Drives the "Overleg" tab's unread badge on narrow screens (chat has its
  // own permanent column from xl up, so no badge is needed there).
  const [chatSeenCount, setChatSeenCount] = useState(() => state.chatMessages.length);
  // The scenario text starts open (you need to read it), but is collapsible
  // afterward to reclaim vertical space — biggest single space cost on a
  // small screen. Re-opens automatically for each new case (the "adjusting
  // state during render" pattern, not an effect, so it can't cascade).
  const [dossierOpen, setDossierOpen] = useState(true);
  const [dossierPuzzleId, setDossierPuzzleId] = useState<string | undefined>(undefined);
  // The scenario types itself out once per case: not again when the dossier
  // is collapsed and re-opened, and not after a refresh deep into a round.
  const [typedPuzzleId, setTypedPuzzleId] = useState<string | undefined>(undefined);
  const advancingToNextRoundRef = useRef(false);
  // Mirrors advancingToNextRoundRef into render-visible state purely to
  // disable the "next case" buttons while a round-advance is in flight —
  // the ref alone already makes handleNextCase itself double-submit-safe
  // (set synchronously before the first await, so a same-tick double click
  // is a no-op), this only adds visible feedback and shrinks the window in
  // which a second, slower actor (e.g. the same host open in another tab)
  // could still race the server.
  const [isAdvancingRound, setIsAdvancingRound] = useState(false);

  useEffect(() => {
    if (state.room?.status === "lobby") {
      router.push(`/room/${code}`);
    }
  }, [state.room?.status, code, router]);

  // No stored player id for this room on this device (new device, cleared
  // storage, private window) — without this, the loading guard below never
  // clears and the player is stuck on a spinner forever. The lobby has the
  // join form to get back in (as a new player — see JoinRoomForm).
  useEffect(() => {
    if (!playerId) {
      router.push(`/room/${code}`);
    }
  }, [playerId, code, router]);

  // Nothing else in the app ever sets a room to "finished" — the final
  // scoreboard is purely a client-side render (no more rounds, or hardcore
  // mode out of team lives), the room just sits at "revealed" forever.
  // This is the one place both of those endings are already detected, so
  // it's also the natural place to flip the status that player_stats'
  // games_played hook (see schema.sql: apply_room_finished_stats) listens
  // for. Host-only and idempotent (guarded by the trigger's own old->new
  // check), so a redundant call from a race is harmless.
  const finishedHandledRef = useRef(false);
  useEffect(() => {
    const room = state.room;
    if (!room || playerId !== room.host_id || room.status === "finished") return;
    if (finishedHandledRef.current) return;

    const outOfRounds = room.status === "revealed" && !hasMoreRounds(room.round, room.max_rounds);
    const outOfLives = room.hardcore_mode && room.team_lives_remaining === 0;
    if (!outOfRounds && !outOfLives) return;

    finishedHandledRef.current = true;
    updateRoomStatus(supabase, room.id, "finished");
  }, [state.room, playerId, supabase]);

  const timeUpHandledForRoundRef = useRef<number | null>(null);
  useEffect(() => {
    const room = state.room;
    const puzzle = state.puzzle;
    if (!room || !puzzle || room.status !== "playing") return;
    if (playerId !== room.host_id) return;
    if (!isRoundTimeUp(room.round_started_at, room.round_duration_seconds, now)) return;
    if (timeUpHandledForRoundRef.current === room.round) return;

    timeUpHandledForRoundRef.current = room.round;
    const narratorPlayer = state.players.find((p) => p.id === room.narrator_id);
    logCaseOutcome(supabase, {
      roomId: room.id,
      round: room.round,
      puzzleTitle: puzzle.title,
      difficulty: puzzle.difficulty,
      outcome: "unsolved",
      solverName: null,
      narratorName: narratorPlayer?.name ?? null,
      narratorUserId: narratorPlayer?.user_id ?? null,
      questionsAsked: state.questions.length,
    });
    updateRoomStatus(supabase, room.id, "revealed");
  }, [state.room, state.puzzle, state.players, state.questions, playerId, now, supabase]);

  // Closes a saboteur round's accusation vote once its window has run out —
  // tallying, scoring, and revealing all happen server-side (see
  // close_accusation_vote), this just triggers it once.
  const accusationCloseHandledForRoundRef = useRef<number | null>(null);
  useEffect(() => {
    const room = state.room;
    const secret = state.roundSecret;
    if (!room || room.status !== "revealed" || !room.saboteur_mode) return;
    if (!secret || secret.revealed) return;
    if (playerId !== room.host_id) return;
    if (accusationCloseHandledForRoundRef.current === room.round) return;
    if (!isAccusationTimeUp(room.revealed_at, now)) return;

    accusationCloseHandledForRoundRef.current = room.round;
    closeAccusationVote(supabase, room.id, room.round);
  }, [state.room, state.roundSecret, playerId, now, supabase]);

  const autoAdvanceHandledForRoundRef = useRef<number | null>(null);
  useEffect(() => {
    const room = state.room;
    if (!room || room.status !== "revealed" || !room.revealed_at) return;
    if (!hasMoreRounds(room.round, room.max_rounds)) return;
    if (playerId !== room.host_id) return;
    if (autoAdvanceHandledForRoundRef.current === room.round) return;
    const saboteurRoundApplies = state.roundSecret !== null && room.saboteur_mode;
    const anchor =
      room.game_mode === "snippers"
        ? snippersNextRoundAnchor(room.revealed_at)
        : nextRoundCountdownAnchor(room.revealed_at, saboteurRoundApplies);
    if (!isNextRoundTimeUp(anchor, now)) return;

    autoAdvanceHandledForRoundRef.current = room.round;
    handleNextCase();
    // handleNextCase closes over state directly and is redefined every render;
    // including it here would just make this effect re-run every render for no
    // behavioral difference (the ref guard above already makes it idempotent
    // per round).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.room, state.roundSecret, playerId, now]);

  // Tracks how long the Verteller has been continuously absent from
  // Presence — Presence itself only reports "online or not right now", so
  // this is the only place that remembers *since when*.
  const narratorOfflineSinceRef = useRef<number | null>(null);
  useEffect(() => {
    const narratorId = state.room?.narrator_id ?? null;
    const isOnline = !narratorId || state.onlinePlayerIds.has(narratorId);
    if (isOnline) {
      narratorOfflineSinceRef.current = null;
    } else if (narratorOfflineSinceRef.current === null) {
      narratorOfflineSinceRef.current = Date.now();
    }
  }, [state.room?.narrator_id, state.onlinePlayerIds]);

  // Once the Verteller has been offline past NARRATOR_OFFLINE_TIMEOUT_MS,
  // automatically hands the role to a random online player — no banner, no
  // manual choice. claim_narrator is host-only server-side (see schema.sql:
  // any-member reassignment used to open a score-manipulation path via
  // increment_player_score), so only the host's own client acts here; if the
  // host is also offline, claim_host lets a successor become host first,
  // and their client picks this up on the next render.
  const narratorTakeoverAttemptedRef = useRef<string | null>(null);
  useEffect(() => {
    const room = state.room;
    const narratorId = room?.narrator_id ?? null;
    const offlineSince = narratorOfflineSinceRef.current;
    if (!room || !narratorId || offlineSince === null) return;
    if (now - offlineSince < NARRATOR_OFFLINE_TIMEOUT_MS) return;

    const isHostClient = state.players.find((p) => p.id === playerId)?.is_host ?? false;
    if (!isHostClient) return;

    const episodeKey = `${narratorId}:${offlineSince}`;
    if (narratorTakeoverAttemptedRef.current === episodeKey) return;

    const candidate = pickRandomOnlineCandidate(state.players, state.onlinePlayerIds, narratorId);
    if (!candidate) return;

    narratorTakeoverAttemptedRef.current = episodeKey;
    claimNarrator(supabase, room.id, candidate.id);
  }, [now, state.room, state.players, state.onlinePlayerIds, playerId, supabase]);

  if (state.error) {
    return (
      <p className="text-sm text-danger">
        {t("errorPrefix", { error: state.error })}
      </p>
    );
  }

  if (!state.room || !state.puzzle || !playerId) {
    return (
      <p className="text-sm text-text-secondary">{t("loadingCase")}</p>
    );
  }

  const { room, puzzle, players, questions, guesses, hints, chatMessages } = state;

  if (puzzle.id !== dossierPuzzleId) {
    setDossierPuzzleId(puzzle.id);
    setDossierOpen(true);
  }

  if (room.hardcore_mode && room.team_lives_remaining === 0) {
    return (
      <Dialog>
        <GameOverScreen
          supabase={supabase}
          room={room}
          players={players}
          isHost={playerId === room.host_id}
          playerName={players.find((p) => p.id === playerId)?.name ?? ""}
          onNewGame={() => router.push("/")}
        />
      </Dialog>
    );
  }

  const currentPlayer = players.find((p) => p.id === playerId);
  const narrating = currentPlayer ? isNarrator(currentPlayer, room.narrator_id) : false;
  const isHost = playerId === room.host_id;
  // "finished" is the last round's reveal after the host has flagged the
  // game over (see the effect above) — still a revealed round. Treating it
  // as unrevealed made the final scoreboard and solution vanish for
  // everyone a moment after they appeared, and brought the guess forms back.
  const isRevealed = room.status === "revealed" || room.status === "finished";
  const isSpectator = currentPlayer?.is_spectator ?? false;
  const narratorName = players.find((p) => p.id === room.narrator_id)?.name ?? null;

  const needsBriefing = narrating && !isRevealed && puzzle.id !== briefingSeenPuzzleId;
  const solver = guesses.find((g) => g.status === "correct");
  const nextNarrator = pickNextNarrator(players, room.narrator_id);

  // roundSecret is already scoped to room.round by useGameState (reset on
  // every round change) — non-null here means either "you're this round's
  // saboteur" (pre-reveal) or "the accusation vote for this round has
  // closed" (post-reveal, visible to everyone).
  const roundSecret = state.roundSecret;
  const isSaboteur = roundSecret?.saboteur_id === playerId;
  const needsSaboteurBriefing = isSaboteur && !isRevealed && puzzle.id !== saboteurBriefingSeenPuzzleId;
  const accusationApplies = roundSecret !== null && room.saboteur_mode;
  const accusationOpen = accusationApplies && isRevealed && !roundSecret.revealed;
  const accusationSecondsLeft = accusationOpen
    ? secondsUntilAccusationCloses(room.revealed_at, now)
    : null;
  const clueCount = questions.filter((q) => q.answer === "yes").length;
  const unansweredCount = questions.filter((q) => q.answer === null).length;
  const pendingGuessCount = guesses.filter((g) => g.status === "pending").length;
  const unreadChatCount = Math.max(0, chatMessages.length - chatSeenCount);
  const incorrectGuessCount = guesses.filter((g) => g.status === "incorrect").length;
  const answeredCount = questions.length - unansweredCount;

  async function handlePinToBoard(questionId: string) {
    if (!playerId) return;
    await pinQuestion(supabase, {
      roomId: room.id,
      playerId,
      questionId,
      x: 0.5 + (Math.random() - 0.5) * 0.2,
      y: 0.5 + (Math.random() - 0.5) * 0.2,
    });
    setCorkboardOpen(true);
  }

  async function handleNextCase() {
    const currentRoom = state.room;
    if (!currentRoom || advancingToNextRoundRef.current) return;

    // Snippers has no Verteller to rotate: pick a puzzle that has fragments
    // and let the database set the round and deal in one go.
    if (currentRoom.game_mode === "snippers") {
      advancingToNextRoundRef.current = true;
      setIsAdvancingRound(true);
      setNextCaseError(null);
      try {
        const nextRound = nextRoundNumber(currentRoom.round);
        const nextPuzzle = await getRandomPuzzle(
          supabase,
          locale,
          currentRoom.played_puzzle_ids,
          currentRoom.pack_theme_filter ?? [],
          currentRoom.community_pack_ids,
          targetDifficultyForRound(nextRound, currentRoom.max_rounds),
          true
        );
        await startSnippersRound(supabase, currentRoom.id, nextPuzzle.id, nextRound);
      } catch (error) {
        setNextCaseError(getErrorMessage(error, t("nextCaseError")));
      } finally {
        advancingToNextRoundRef.current = false;
        setIsAdvancingRound(false);
      }
      return;
    }

    const narrator = pickNextNarrator(state.players, currentRoom.narrator_id);
    if (!narrator) return;

    advancingToNextRoundRef.current = true;
    setIsAdvancingRound(true);
    setNextCaseError(null);
    try {
      const nextRound = nextRoundNumber(currentRoom.round);
      const nextPuzzle = await getRandomPuzzle(
        supabase,
        locale,
        currentRoom.played_puzzle_ids,
        currentRoom.pack_theme_filter ?? [],
        currentRoom.community_pack_ids,
        targetDifficultyForRound(nextRound, currentRoom.max_rounds)
      );
      await setNarrator(supabase, currentRoom.id, narrator.id);
      await setRoomPuzzle(supabase, currentRoom.id, nextPuzzle.id, currentRoom.played_puzzle_ids);
      await advanceRoomRound(supabase, currentRoom.id, nextRound);

      if (currentRoom.saboteur_mode && canAssignSaboteur(state.players)) {
        const saboteur = pickSaboteur(state.players, narrator.id);
        if (saboteur) {
          await assignSaboteur(supabase, {
            roomId: currentRoom.id,
            round: nextRound,
            saboteurId: saboteur.id,
          });
        }
      }
    } catch (error) {
      setNextCaseError(getErrorMessage(error, t("nextCaseError")));
    } finally {
      advancingToNextRoundRef.current = false;
      setIsAdvancingRound(false);
    }
  }

  async function handleSkipPuzzle() {
    const currentRoom = state.room;
    if (!currentRoom || isSkippingPuzzle) return;
    if (
      (questions.length > 0 || guesses.length > 0) &&
      !window.confirm(t("skipConfirm"))
    ) {
      return;
    }

    setIsSkippingPuzzle(true);
    setSkipPuzzleError(null);
    try {
      const nextPuzzle = await getRandomPuzzle(
        supabase,
        locale,
        currentRoom.played_puzzle_ids,
        currentRoom.pack_theme_filter ?? [],
        currentRoom.community_pack_ids,
        targetDifficultyForRound(currentRoom.round, currentRoom.max_rounds)
      );
      await setRoomPuzzle(supabase, currentRoom.id, nextPuzzle.id, currentRoom.played_puzzle_ids);
      // Otherwise the manual drawer can stay open on top of the new
      // briefing dialog that needsBriefing triggers for the fresh puzzle.
      setCaseDrawerOpen(false);
    } catch (error) {
      setSkipPuzzleError(getErrorMessage(error, t("skipPuzzleError")));
    } finally {
      setIsSkippingPuzzle(false);
    }
  }

  if (room.game_mode === "snippers") {
    return (
      <SnippersPlayClient
        supabase={supabase}
        state={state}
        playerId={playerId}
        locale={locale}
        now={now}
        onNextCase={handleNextCase}
        isAdvancingRound={isAdvancingRound}
        nextCaseError={nextCaseError}
      />
    );
  }

  return (
    <>
      {needsBriefing && (
        // Mobile only — desktop already shows the dossier/oplossing inline
        // permanently, so there's nothing to gate there.
        <div className="xl:hidden">
          <Dialog>
            <NarratorBriefingScreen
              title={puzzle.title}
              scenario={puzzle.scenario}
              solution={puzzle.solution}
              onAcknowledge={() => setBriefingSeenPuzzleId(puzzle.id)}
              onSkip={handleSkipPuzzle}
              isSkipping={isSkippingPuzzle}
              skipError={skipPuzzleError}
            />
          </Dialog>
        </div>
      )}

      {needsSaboteurBriefing && (
        // No xl:hidden gate here — unlike the Verteller, the saboteur has
        // no persistent inline solution surface at any width, so this is
        // the only place they ever see it.
        <Dialog>
          <SaboteurBriefingScreen
            solution={puzzle.solution}
            onAcknowledge={() => setSaboteurBriefingSeenPuzzleId(puzzle.id)}
          />
        </Dialog>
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
        {/* Status bar. Below lg it's two deliberate rows instead of one
            row that happens to wrap (which left everything bunched on the
            left with the right half empty): the case number and the timer
            — what you glance at — on top, at opposite ends; room code,
            players and corkboard spread across the row beneath. From lg up
            there's room for everything on one line again. */}
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 pt-1 [grid-area:status] lg:flex lg:flex-wrap lg:gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <h2 className="font-display text-[26px] uppercase leading-none">
              {t("caseOf", { round: room.round + 1 })}
              {room.max_rounds > 0 && (
                <span className="text-[#8c8578]"> {t("caseOfTotal", { total: room.max_rounds })}</span>
              )}
            </h2>
            <span className="hidden rounded-md border-2 border-[#3a3a3a] px-2.5 py-0.5 text-[13px] font-extrabold tracking-[0.14em] text-[#cfc7b5] lg:inline">
              {room.code}
            </span>
            {narrating && <span className="text-sm font-bold text-text-primary">{t("youAreNarrator")}</span>}
            {isSpectator && <span className="text-sm font-bold text-text-secondary">{t("spectator")}</span>}
            {narrating && !isRevealed && (
              <span className="hidden text-sm text-text-secondary sm:inline">
                {incorrectGuessCount > 0 && (
                  <span className="text-danger">{t("wrongCount", { count: incorrectGuessCount })} · </span>
                )}
                {t("answeredCountLabel", { count: answeredCount })}
              </span>
            )}
          </div>
          <span className="hidden flex-1 lg:block" />
          <div className="col-span-2 row-start-2 flex flex-wrap items-center justify-between gap-3 lg:justify-start">
            {/* Room code moves into this row below lg (it's in the title
                group from lg up), so the top row stays case number + timer. */}
            <span className="rounded-md border-2 border-[#3a3a3a] px-2.5 py-0.5 text-[13px] font-extrabold tracking-[0.14em] text-[#cfc7b5] lg:hidden">
              {room.code}
            </span>
            <div className="xl:hidden">
              <PlayersStrip players={players} narratorId={room.narrator_id} onOpen={() => setPlayersOpen(true)} />
            </div>
            {room.hardcore_mode && room.team_lives_remaining !== null && room.team_lives_total !== null && (
              <TeamLivesDisplay remaining={room.team_lives_remaining} total={room.team_lives_total} />
            )}
            {/* CorkboardOverlay itself switches between the freeform
                drag-and-connect canvas (xl+, where fixed-width 180-200px
                cards and connector-drag targets have room) and a plain
                tap-friendly list (below xl) — so the button stays visible
                at every size instead of the feature disappearing on phones. */}
            <div className="flex items-center gap-2">
              {!narrating && !isSpectator && (
                <CorkboardButton onClick={() => setCorkboardOpen(true)} />
              )}
              {/* Overleg shortcut below xl (xl+ has a permanent chat
                  column). Lives here, next to the corkboard, rather than on
                  a row of its own in the column below, where it cost a
                  whole line of a phone screen for one small button. */}
              {!isRevealed && (
                <ChatIconButton
                  compact
                  className="xl:hidden"
                  onClick={() => {
                    setChatDrawerOpen(true);
                    setChatSeenCount(chatMessages.length);
                  }}
                  unreadCount={unreadChatCount}
                />
              )}
            </div>
          </div>
          {room.round_started_at && (
            <div className="col-start-2 row-start-1 justify-self-end">
              <Timer
                startedAt={room.round_started_at}
                now={now}
                durationSeconds={room.round_duration_seconds}
              />
            </div>
          )}
        </div>

        {/* "Vast": never grows with the game — the dossier, the private
            Verteller panel, and (for raders) the ask/solve forms all live
            here so they're never at the mercy of a long Verhoor/Postvak. */}
        <div className="flex flex-col gap-4 [grid-area:vast] sm:gap-5">
          {/* Verteller already knows the case and the solution — pinning
              both open here is what was pushing Postvak (the thing that
              actually needs attention) off the bottom of the screen below
              xl. So below xl it's a single button opening NarratorCaseDrawer
              instead; from xl up there's no space pressure, so it stays
              inline exactly like the rader's dossier does. Raders need the
              scenario actively (to ask questions), so theirs stays inline
              and open/closed as before at every width. */}
          <div className={narrating ? "hidden xl:block" : undefined}>
            {/* The case itself is the one loud surface on the screen: a
                yellow paperback cover with ink text. */}
            <div className="relative overflow-hidden rounded-md border-2 border-border bg-bg-secondary px-5 py-5 text-text-primary sm:px-[30px] sm:py-[26px]">
              <p className="relative text-sm font-extrabold text-text-secondary">
                {narratorName ? t("narratorIs", { name: narratorName }) : t("caseDossierLabel")}
                {puzzle.category && ` · ${puzzle.category}`}
              </p>
              <button
                type="button"
                onClick={() => setDossierOpen((v) => !v)}
                aria-expanded={dossierOpen}
                className="group relative mt-2 flex w-full cursor-pointer items-start justify-between gap-4 text-left"
              >
                <h1
                  key={puzzle.id}
                  className="title-stamp min-w-0 font-display text-[32px] uppercase leading-[0.95] sm:text-[46px]"
                >
                  {puzzle.title}
                </h1>
                {/* Makes it visible that the dossier folds open and shut —
                    the whole title row is the button, this is its handle.
                    Points down when closed, up when open. */}
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#3a3a3a] text-text-secondary transition-colors group-hover:border-accent group-hover:text-accent sm:mt-1.5"
                >
                  <svg
                    viewBox="0 0 12 8"
                    className={`h-2 w-3 transition-transform duration-200 ${dossierOpen ? "rotate-180" : ""}`}
                  >
                    <path
                      d="M1 1l5 5 5-5"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      fill="none"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </button>
              {dossierOpen && (
                <p className="relative mt-3 max-w-[40em] text-base leading-[1.6] text-text-primary/90 sm:text-lg">
                  <TypewriterText
                    key={puzzle.id}
                    text={puzzle.scenario}
                    animate={
                      puzzle.id !== typedPuzzleId &&
                      (!room.round_started_at ||
                        now - new Date(room.round_started_at).getTime() < TYPEWRITER_FRESH_MS)
                    }
                    startDelayMs={450}
                    onDone={() => setTypedPuzzleId(puzzle.id)}
                  />
                </p>
              )}
            </div>
          </div>

          {narrating && (
            <div className="xl:hidden">
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => setCaseDrawerOpen(true)}
              >
                {t("caseAndSolution")}
              </Button>
            </div>
          )}

          {narrating && !isRevealed && (
            <div className="hidden xl:block">
              <NarratorTensionPanel
                solution={puzzle.solution}
                guesses={guesses}
                questions={questions}
                onSkip={handleSkipPuzzle}
                isSkipping={isSkippingPuzzle}
                skipError={skipPuzzleError}
              />
            </div>
          )}

          {isRevealed && (
            <SolutionReveal supabase={supabase} puzzle={puzzle} solverName={solver?.player_name} />
          )}

          {accusationApplies && roundSecret && (
            <>
              {!roundSecret.revealed ? (
                <AccusationPanel
                  supabase={supabase}
                  roomId={room.id}
                  round={room.round}
                  playerId={playerId}
                  players={players}
                  narratorId={room.narrator_id}
                  narrating={narrating}
                  isSpectator={isSpectator}
                  myVote={state.roundAccusations.find((a) => a.voter_id === playerId)}
                  secondsLeft={accusationSecondsLeft}
                />
              ) : (
                <AccusationReveal
                  players={players}
                  saboteurId={roundSecret.saboteur_id}
                  accusations={state.roundAccusations}
                  playerId={playerId}
                  wasSolved={
                    state.caseLog.find((entry) => entry.round === room.round)?.outcome === "solved"
                  }
                />
              )}
            </>
          )}

          {!narrating && !isRevealed && (
            isSpectator ? (
              <Card>
                <p className="text-sm text-text-secondary">{t("spectatorWaiting")}</p>
              </Card>
            ) : (
              <CaseActionBar
                supabase={supabase}
                roomId={room.id}
                puzzleId={puzzle.id}
                playerId={playerId}
                playerName={currentPlayer?.name ?? ""}
                round={room.round}
                guesses={guesses}
                coins={
                  room.coins_mode && currentPlayer
                    ? {
                        me: currentPlayer,
                        teammates: players.filter(
                          (p) => p.id !== currentPlayer.id && p.id !== room.narrator_id && !p.is_spectator
                        ),
                        now,
                      }
                    : undefined
                }
              />
            )
          )}
        </div>

        {/* "Main": whatever grows with the game, as tabs so only one pane
            occupies this space at a time. This block scrolls in place once
            it hits the viewport cap, instead of pushing "vast" or the
            footer around. */}
        {/* Below lg: no sticky/max-height here — the grid row itself
            (minmax(0, 1fr) in .desk-layout) fills whatever space "vast"
            isn't using, so this box grows when the dossier is collapsed
            instead of shrink-wrapping to its own (often short) content.
            `flex flex-col` + `min-h-0` here (paired with `flex-1 min-h-0`
            on Tabs) is what actually passes that height down to the active
            pane — a `height:100%` chain breaks silently the moment any
            link in it doesn't have a spec-definite height; flex-grow
            doesn't have that failure mode. */}
        <div className="flex min-h-0 flex-col overflow-y-auto [grid-area:main] lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] xl:static xl:max-h-none xl:overflow-visible">
          <div className="flex min-h-0 flex-1 flex-col xl:hidden">
            {narrating ? (
              <Tabs
                defaultTab="postvak"
                tabs={[
                  {
                    key: "postvak",
                    label: t("inboxTab"),
                    badge: unansweredCount + pendingGuessCount,
                    content: isRevealed ? (
                      <p className="text-sm text-text-secondary">{t("caseClosedLabel")}</p>
                    ) : (
                      <NarratorInbox
                        supabase={supabase}
                        roomId={room.id}
                        round={room.round}
                        puzzle={puzzle}
                        questions={questions}
                        guesses={guesses}
                        players={players}
                        narratorId={room.narrator_id}
                        playerId={playerId}
                        playerName={currentPlayer?.name ?? ""}
                        hardcoreMode={room.hardcore_mode}
                        teamLivesRemaining={room.team_lives_remaining}
                        coinsMode={room.coins_mode}
                      />
                    ),
                  },
                  {
                    key: "archief",
                    label: t("archiveTab"),
                    content: (
                      <NarratorArchive
                        supabase={supabase}
                        roomId={room.id}
                        round={room.round}
                        questions={questions}
                        guesses={guesses}
                      />
                    ),
                  },
                ]}
              />
            ) : (
              <Tabs
                defaultTab="aanwijzingen"
                tabs={[
                  {
                    key: "aanwijzingen",
                    label: t("cluesTab"),
                    badge: clueCount,
                    content: (
                      <CluesList
                        questions={questions}
                        onPinToBoard={isSpectator ? undefined : handlePinToBoard}
                      />
                    ),
                  },
                  {
                    key: "verhoor",
                    label: t("interrogationTab"),
                    badge: unansweredCount,
                    content: (
                      <div className="rounded-[10px] border-2 border-border bg-bg-secondary px-4 py-1.5">
                        <InterrogationLog
                          supabase={supabase}
                          roomId={room.id}
                          round={room.round}
                          questions={questions}
                          narrating={narrating}
                          hints={hints}
                        />
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </div>

          <div className="hidden min-h-0 flex-1 flex-col xl:flex">
            {narrating ? (
              <Tabs
                defaultTab="postvak"
                tabs={[
                  {
                    key: "postvak",
                    label: t("inboxTab"),
                    badge: unansweredCount + pendingGuessCount,
                    content: isRevealed ? (
                      <p className="text-sm text-text-secondary">{t("caseClosedLabel")}</p>
                    ) : (
                      <NarratorInbox
                        supabase={supabase}
                        roomId={room.id}
                        round={room.round}
                        puzzle={puzzle}
                        questions={questions}
                        guesses={guesses}
                        players={players}
                        narratorId={room.narrator_id}
                        playerId={playerId}
                        playerName={currentPlayer?.name ?? ""}
                        hardcoreMode={room.hardcore_mode}
                        teamLivesRemaining={room.team_lives_remaining}
                        coinsMode={room.coins_mode}
                      />
                    ),
                  },
                  {
                    key: "archief",
                    label: t("archiveTab"),
                    content: (
                      <NarratorArchive
                        supabase={supabase}
                        roomId={room.id}
                        round={room.round}
                        questions={questions}
                        guesses={guesses}
                      />
                    ),
                  },
                ]}
              />
            ) : (
              // Wide screens have room for both at once, side by side, as
              // in the design: the full Verhoor next to the confirmed facts.
              <div className="flex flex-wrap items-start gap-5">
                <section className="min-w-0 flex-[3_1_340px] rounded-[10px] border-2 border-border bg-bg-secondary px-5 pb-2 pt-5">
                  <h2 className="mb-1.5 font-display text-[22px] uppercase text-text-primary">
                    {t("interrogationHeading", { count: questions.length })}
                  </h2>
                  <InterrogationLog
                    supabase={supabase}
                    roomId={room.id}
                    round={room.round}
                    questions={questions}
                    narrating={narrating}
                    hints={hints}
                  />
                </section>
                <div className="min-w-0 flex-[2_1_240px]">
                  <CluesList
                    questions={questions}
                    onPinToBoard={isSpectator ? undefined : handlePinToBoard}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right-hand column from xl up, spanning both rows: standings,
            then Overleg. Sticky, with Overleg's message list scrolling
            inside a capped height, so a long chat never stretches the page. */}
        <aside className="hidden flex-col gap-5 [grid-area:aside] xl:sticky xl:top-6 xl:flex xl:max-h-[calc(100vh-3rem)]">
          <PlayersPanel
            players={players}
            narratorId={room.narrator_id}
            playerId={playerId}
            onOpenDetails={() => setPlayersOpen(true)}
          />
          <ChatPanel
            supabase={supabase}
            roomId={room.id}
            playerId={playerId}
            playerName={currentPlayer?.name ?? ""}
            chatMessages={chatMessages}
            chatReactions={state.chatReactions}
            narrating={narrating}
            className="min-h-0"
          />
        </aside>

        {isRevealed && hasMoreRounds(room.round, room.max_rounds) && isHost && (
          <div className="[grid-area:footer]">
            <Card>
              <p className="mb-3 text-sm text-text-secondary">
                {nextNarrator
                  ? t("nextNarratorLabel", { name: nextNarrator.name })
                  : t("notEnoughPlayers")}
              </p>
              {nextCaseError && (
                <p className="mb-3 text-sm text-danger">{nextCaseError}</p>
              )}
              <Button
                className="w-full"
                onClick={handleNextCase}
                disabled={!nextNarrator || isAdvancingRound}
              >
                {t("nextCase")}
              </Button>
            </Card>
          </div>
        )}
      </div>

      {!narrating && (
        <HintSnackbar latestHint={!isRevealed ? hints[hints.length - 1] ?? null : null} />
      )}

      {isRevealed && hasMoreRounds(room.round, room.max_rounds) && room.revealed_at && (
        <NextRoundCountdown
          seconds={
            secondsUntilNextRound(nextRoundCountdownAnchor(room.revealed_at, accusationApplies), now) ?? 0
          }
          action={
            isHost
              ? { label: t("nextCase"), onClick: handleNextCase, disabled: !nextNarrator || isAdvancingRound }
              : undefined
          }
        />
      )}

      {isRevealed && !hasMoreRounds(room.round, room.max_rounds) && (
        <Dialog>
          <FinalScoreboard
            supabase={supabase}
            room={room}
            players={players}
            isHost={isHost}
            playerName={currentPlayer?.name ?? ""}
            onPlayAnotherRound={handleNextCase}
            isAdvancing={isAdvancingRound}
            onNewGame={() => router.push("/")}
          />
          {isHost && nextCaseError && (
            <p className="mt-2 text-sm text-danger">{nextCaseError}</p>
          )}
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
          narratorId={room.narrator_id}
          onlinePlayerIds={state.onlinePlayerIds}
          onKick={isHost ? createKickHandler(supabase, players) : undefined}
          onClose={() => setPlayersOpen(false)}
        />
      )}

      {caseDrawerOpen && (
        // xl+ already shows the dossier/oplossing inline (see "vast"
        // above) — the drawer would just be a redundant overlay there, so
        // this wrapper keeps the auto-open-per-round logic breakpoint-
        // agnostic while only ever rendering the overlay below xl.
        <div className="xl:hidden">
          <NarratorCaseDrawer
            title={puzzle.title}
            scenario={puzzle.scenario}
            solution={puzzle.solution}
            guesses={guesses}
            questions={questions}
            onClose={() => setCaseDrawerOpen(false)}
            onSkip={handleSkipPuzzle}
            isSkipping={isSkippingPuzzle}
            skipError={skipPuzzleError}
          />
        </div>
      )}

      {chatDrawerOpen && (
        <ChatDrawer
          supabase={supabase}
          roomId={room.id}
          playerId={playerId}
          playerName={currentPlayer?.name ?? ""}
          chatMessages={chatMessages}
          chatReactions={state.chatReactions}
          narrating={narrating}
          onClose={() => {
            setChatDrawerOpen(false);
            setChatSeenCount(chatMessages.length);
          }}
        />
      )}

      {corkboardOpen && !narrating && (
        <CorkboardOverlay
          supabase={supabase}
          roomId={room.id}
          playerId={playerId}
          playerName={currentPlayer?.name ?? ""}
          players={state.players}
          questions={questions}
          isHost={isHost}
          onClose={() => setCorkboardOpen(false)}
        />
      )}
    </>
  );
}
