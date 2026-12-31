"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { getStoredPlayerId } from "@/lib/session";
import { getErrorMessage } from "@/lib/errors";
import { useGameState } from "@/lib/game/useGameState";
import { useNowTick } from "@/lib/game/useNowTick";
import { useRoomRpc } from "@/lib/game/useRoomRpc";
import { isCoNarrator, pickNextTeller } from "@/lib/game/narrator";
import { hasMoreRounds } from "@/lib/game/rounds";
import { isAccusationTimeUp, secondsUntilAccusationCloses } from "@/lib/game/accusation";
import { pickRandomOnlineCandidate } from "@/lib/game/membership";
import { beginCase, finishGame, getCaseProgress } from "@/lib/supabase/caseFlow";
import { getWitnessState } from "@/lib/supabase/witness";
import { closeAccusationVote } from "@/lib/supabase/roundSecrets";
import { claimNarrator } from "@/lib/supabase/players";
import { NO_SUITABLE_CASES, NOT_ENOUGH_PLAYERS, rpcErrorCode } from "@/lib/supabase/rpc";
import { SnippersPlayClient } from "@/components/snippers/SnippersPlayClient";
import { SnippersAftermath } from "@/components/snippers/SnippersAftermath";
import { WitnessTable } from "@/components/witness/WitnessTable";
import { WitnessReveal } from "@/components/witness/WitnessReveal";
import { ClaimHostBanner } from "@/components/ClaimHostBanner";
import { AccusationPanel } from "./AccusationPanel";
import { AccusationReveal } from "./AccusationReveal";
import { ClassicTable } from "./ClassicTable";
import { FinalScreen } from "./FinalScreen";
import { RevealScreen } from "./RevealScreen";

// How long the narrator must be away before the role moves on by itself: long
// enough that a refresh or a locked phone doesn't cost anyone their turn.
const NARRATOR_OFFLINE_TIMEOUT_MS = 90 * 1000;

/**
 * Decides which screen the room is on. The database owns every transition
 * (see supabase/migrations: begin_case, resolve_case, finish_game); this only
 * asks for them and shows where the room is, so any device can fall away or
 * come back at any moment.
 */
export function GamePlayClient({ code }: { code: string }) {
  const [playerId] = useState(() => getStoredPlayerId(code));
  const locale = useLocale();
  const { state, supabase, isLive, refreshNarratorView } = useGameState(code, playerId, locale);
  const router = useRouter();
  const now = useNowTick();
  const t = useTranslations("GamePlayClient");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { room, players, puzzle } = state;
  const me = players.find((p) => p.id === playerId);

  const isLead = !!room && !!me && me.id === room.narrator_id;
  const narrating = isLead || (!!room && isCoNarrator(me, room));
  const isHost = !!room && playerId === room.host_id;
  const isRevealed = room?.status === "revealed" || room?.status === "finished";

  const progress = useRoomRpc(
    room && room.game_mode === "classic" ? room : null,
    () => getCaseProgress(supabase, room!.id, locale),
    narrating ? "narrator" : "rader"
  );
  const witness = useRoomRpc(
    room && room.game_mode === "witness" ? room : null,
    () => getWitnessState(supabase, room!.id, locale),
    me?.is_spectator ? "spectator" : "witness"
  );

  // Not a member on this device (new phone, cleared data, removed by the
  // host), or the room is back in the lobby: the lobby has the way in.
  const notSeated = !playerId || (!!room && players.length > 0 && !me);
  useEffect(() => {
    if (notSeated || room?.status === "lobby") router.push(`/room/${code}`);
  }, [notSeated, room?.status, code, router]);

  // Became (co-)narrator halfway: the solution wasn't readable before.
  const needsSolution = narrating && !isRevealed && !!puzzle && puzzle.id === room?.current_puzzle_id && !puzzle.solution;
  useEffect(() => {
    if (needsSolution) refreshNarratorView();
  }, [needsSolution, refreshNarratorView]);

  // The saboteur reads the solution through their own secret, not as narrator.
  // Closing their vote is the one thing still on a clock; the reveal stays.
  const closedVoteForRef = useRef<number | null>(null);
  useEffect(() => {
    if (!room || room.status !== "revealed" || !isHost) return;
    if (!room.round_has_saboteur || state.roundSecret?.revealed || closedVoteForRef.current === room.round) return;
    if (!isAccusationTimeUp(room.revealed_at, now)) return;
    closedVoteForRef.current = room.round;
    closeAccusationVote(supabase, room.id, room.round);
  }, [room, state.roundSecret, isHost, now, supabase]);

  // Presence only says "online or not right now", so remember since when.
  const offlineSinceRef = useRef<number | null>(null);
  const takeoverForRef = useRef<number | null>(null);
  // Someone whose network blocks live connections never shows as online but
  // can be narrating just fine. Only a narrator who was here and left is
  // replaced automatically; for the rest the banner lets the group decide.
  const seenOnlineRef = useRef<Set<string>>(new Set());
  const narratorAway = !!room?.narrator_id && room.status === "playing" && !state.onlinePlayerIds.has(room.narrator_id);
  useEffect(() => {
    for (const id of state.onlinePlayerIds) seenOnlineRef.current.add(id);
  }, [state.onlinePlayerIds]);
  useEffect(() => {
    offlineSinceRef.current = narratorAway ? (offlineSinceRef.current ?? Date.now()) : null;
  }, [narratorAway]);
  useEffect(() => {
    const since = offlineSinceRef.current;
    if (!room || !isHost || !isLive || since === null || now - since < NARRATOR_OFFLINE_TIMEOUT_MS || takeoverForRef.current === since) return;
    if (!room.narrator_id || !seenOnlineRef.current.has(room.narrator_id)) return;
    const candidate =
      players.find((p) => isCoNarrator(p, room) && state.onlinePlayerIds.has(p.id)) ??
      pickRandomOnlineCandidate(players, state.onlinePlayerIds, room.narrator_id);
    if (!candidate) return;
    takeoverForRef.current = since;
    claimNarrator(supabase, room.id, candidate.id).catch(() => {
      takeoverForRef.current = null;
    });
  }, [now, room, players, state.onlinePlayerIds, isHost, isLive, supabase]);

  async function run(action: () => Promise<unknown>) {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      const reason = rpcErrorCode(err);
      setError(
        reason === NOT_ENOUGH_PLAYERS ? t("notEnoughPlayers") : reason === NO_SUITABLE_CASES ? t("noCases") : getErrorMessage(err, t("nextCaseError"))
      );
    } finally {
      setIsBusy(false);
    }
  }

  if (state.error && !room) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 text-center">
        <p className="text-lg font-bold">{t("roomGone")}</p>
        <a href={locale === "nl" ? "/nl" : "/"} className="text-base font-bold underline underline-offset-4 hover:text-accent">{t("toHome")}</a>
      </div>
    );
  }
  if (!room || !me || !puzzle || puzzle.id !== room.current_puzzle_id) {
    return <p role="status" className="py-16 text-base text-text-secondary">{t("loadingCase")}</p>;
  }

  const hostName = players.find((p) => p.id === room.host_id)?.name ?? "?";
  const outOfLives = room.hardcore_mode && room.team_lives_remaining === 0;
  const nextTeller = pickNextTeller(players, room.narrator_id, state.onlinePlayerIds);
  const next = () => run(() => beginCase(supabase, room.id, "next", { expectedPuzzleId: puzzle.id, narratorId: nextTeller?.id ?? null }));
  const skip = () => {
    if (state.questions.length > 0 && !window.confirm(t("skipConfirm"))) return;
    run(() => beginCase(supabase, room.id, "skip", { expectedPuzzleId: puzzle.id }));
  };

  if (room.status === "finished") {
    return (
      <FinalScreen
        supabase={supabase}
        room={room}
        puzzle={puzzle}
        players={players}
        isHost={isHost}
        playerName={me.name}
        onOneMore={next}
        isBusy={isBusy}
        error={error}
      />
    );
  }

  if (room.status === "revealed") {
    const secret = state.roundSecret;
    const hasVote = room.round_has_saboteur;
    const voteOpen = hasVote && !secret?.revealed;
    const isLast = outOfLives || !hasMoreRounds(room.round, room.max_rounds);
    const outcome = state.caseLog.find((entry) => entry.round === room.round);
    return (
      <>
        <div className="w-full max-w-2xl empty:hidden [&>*]:mb-4">
          <ClaimHostBanner supabase={supabase} roomId={room.id} players={players} hostId={room.host_id} onlinePlayerIds={state.onlinePlayerIds} playerId={playerId} />
        </div>
        <RevealScreen
          supabase={supabase}
          room={room}
          puzzle={puzzle}
          progress={progress.data}
          outcome={outcome}
          isHost={isHost}
          hostName={hostName}
          isLast={isLast}
          nextNarratorName={room.game_mode === "classic" ? (nextTeller?.name ?? null) : null}
          onContinue={isLast ? () => run(() => finishGame(supabase, room.id)) : next}
          isBusy={isBusy}
          blockedReason={voteOpen ? t("voteOpen") : null}
          error={error}
        >
          {room.game_mode === "snippers" && <SnippersAftermath supabase={supabase} state={state} playerId={me.id} locale={locale} />}
          {room.game_mode === "witness" && witness.data && <WitnessReveal state={witness.data} players={players} />}
          {hasVote &&
            (secret?.revealed ? (
              <AccusationReveal
                players={players}
                saboteurId={secret.saboteur_id}
                accusations={state.roundAccusations}
                playerId={me.id}
                wasSolved={outcome?.outcome === "solved"}
                showPoints={room.competitive}
              />
            ) : (
              <AccusationPanel
                supabase={supabase}
                roomId={room.id}
                round={room.round}
                playerId={me.id}
                players={players}
                narratorId={room.narrator_id}
                narrating={isLead}
                isSpectator={me.is_spectator}
                myVote={state.roundAccusations.find((a) => a.voter_id === me.id)}
                secondsLeft={secondsUntilAccusationCloses(room.revealed_at, now)}
              />
            ))}
        </RevealScreen>
      </>
    );
  }

  if (room.game_mode === "snippers") {
    return <SnippersPlayClient supabase={supabase} state={state} playerId={me.id} locale={locale} now={now} />;
  }
  if (room.game_mode === "witness") {
    return (
      <WitnessTable
        supabase={supabase}
        gameState={state}
        room={room}
        puzzle={puzzle}
        me={me}
        witness={witness.data}
        failed={witness.failed}
        onRefresh={witness.refresh}
        now={now}
        isLive={isLive}
        onSkip={skip}
        isBusy={isBusy}
        error={error}
      />
    );
  }
  return (
    <ClassicTable
      supabase={supabase}
      state={state}
      room={room}
      puzzle={puzzle}
      me={me}
      progress={progress.data}
      narrating={narrating}
      now={now}
      isLive={isLive}
      onSkip={skip}
      isBusy={isBusy}
      error={error}
      onProgressChange={progress.refresh}
    />
  );
}
