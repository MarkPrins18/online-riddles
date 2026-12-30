"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import type { GameState } from "@/lib/game/reducer";
import type { CaseProgress } from "@/types/case";
import type { Player } from "@/types/player";
import type { Puzzle } from "@/types/puzzle";
import type { Room } from "@/types/room";
import { isCoNarrator } from "@/lib/game/narrator";
import { pinQuestion } from "@/lib/supabase/board";
import { CaseActionBar } from "./CaseActionBar";
import { CaseDossier } from "./CaseDossier";
import { CaseProgressMeter } from "./CaseProgressMeter";
import { CorkboardButton } from "./CorkboardButton";
import { CorkboardOverlay } from "./CorkboardOverlay";
import { HintSnackbar } from "./HintSnackbar";
import { InterrogationLog } from "./InterrogationLog";
import { KnownCaseControl } from "./KnownCaseControl";
import { NarratorBriefingScreen } from "./NarratorBriefingScreen";
import { NarratorDesk } from "./NarratorDesk";
import { NarratorGoneBanner } from "./NarratorGoneBanner";
import { PlayFrame } from "./PlayFrame";
import { SaboteurBriefingScreen } from "./SaboteurBriefingScreen";
import { TimeUpBar } from "./TimeUpBar";
import { Dialog } from "@/components/ui/Dialog";

/** A classic case being played: the narrator at their desk, everyone else asking. */
export function ClassicTable({
  supabase,
  state,
  room,
  puzzle,
  me,
  progress,
  narrating,
  now,
  isLive,
  onSkip,
  isBusy,
  error,
  onProgressChange,
}: {
  supabase: Client;
  state: GameState;
  room: Room;
  puzzle: Puzzle;
  me: Player;
  progress: CaseProgress | null;
  narrating: boolean;
  now: number;
  isLive: boolean;
  onSkip: () => void;
  isBusy: boolean;
  error: string | null;
  onProgressChange: () => void;
}) {
  const t = useTranslations("GamePlayClient");
  const [briefedFor, setBriefedFor] = useState<string | null>(null);
  const [saboteurBriefedFor, setSaboteurBriefedFor] = useState<string | null>(null);
  const [boardOpen, setBoardOpen] = useState(false);

  const isLead = me.id === room.narrator_id;
  const isHost = me.id === room.host_id;
  const isSaboteur = state.roundSecret?.saboteur_id === me.id;
  const narratorName = state.players.find((p) => p.id === room.narrator_id)?.name ?? null;
  const helpers = state.players.filter((p) => p.id !== room.narrator_id && isCoNarrator(p, room) && state.onlinePlayerIds.has(p.id)).map((p) => p.name);
  const teller = narratorName
    ? helpers.length > 0
      ? t("narratorsAre", { name: narratorName, helpers: helpers.join(", ") })
      : t("narratorIs", { name: narratorName })
    : t("caseDossierLabel");

  // Read the whole story before the first question arrives. Not for someone
  // who already said they know it.
  if (narrating && isLead && briefedFor !== puzzle.id && puzzle.solution && state.questions.length === 0) {
    return (
      <Dialog label={t("youAreNarrator")}>
        <NarratorBriefingScreen
          title={puzzle.title}
          scenario={puzzle.scenario}
          solution={puzzle.solution}
          onAcknowledge={() => setBriefedFor(puzzle.id)}
          onSkip={onSkip}
          isSkipping={isBusy}
          skipError={error}
        />
      </Dialog>
    );
  }

  return (
    <PlayFrame
      supabase={supabase}
      state={state}
      room={room}
      me={me}
      now={now}
      isLive={isLive}
      narrating={narrating}
      roleLabel={narrating ? (isLead ? t("youAreNarrator") : t("youHelpNarrate")) : me.is_spectator ? t("spectator") : null}
      actions={room.corkboard_mode && !narrating ? <CorkboardButton onClick={() => setBoardOpen(true)} /> : undefined}
    >
      {isSaboteur && saboteurBriefedFor !== puzzle.id && puzzle.solution && (
        <Dialog label={t("youAreSaboteur")}>
          <SaboteurBriefingScreen solution={puzzle.solution} onAcknowledge={() => setSaboteurBriefedFor(puzzle.id)} />
        </Dialog>
      )}

      <NarratorGoneBanner supabase={supabase} room={room} players={state.players} onlinePlayerIds={state.onlinePlayerIds} isHost={isHost} />
      <TimeUpBar supabase={supabase} room={room} puzzleId={puzzle.id} now={now} canDecide={narrating || isHost} narratorName={narratorName} />
      {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}

      <CaseDossier
        key={puzzle.id}
        title={puzzle.title}
        scenario={puzzle.scenario}
        label={isLead ? t("caseDossierLabel") : teller}
        isRepeat={room.case_is_repeat}
        // The Narrator has just read it and wants to start telling.
        startedAt={narrating ? null : room.round_started_at}
        now={now}
      />

      {narrating ? (
        <NarratorDesk
          key={`desk-${puzzle.id}`}
          supabase={supabase}
          room={room}
          puzzle={puzzle}
          progress={progress}
          questions={state.questions}
          guesses={state.guesses}
          hints={state.hints}
          players={state.players}
          me={me}
          now={now}
          onSkip={onSkip}
          isSkipping={isBusy}
          onProgressChange={onProgressChange}
        />
      ) : (
        <>
          {me.is_spectator ? (
            <p className="text-base font-bold text-text-secondary">{t("spectatorWaiting")}</p>
          ) : (
            <CaseActionBar
              supabase={supabase}
              roomId={room.id}
              puzzleId={puzzle.id}
              playerId={me.id}
              playerName={me.name}
              round={room.round}
              guesses={state.guesses}
              showExamples={state.questions.length === 0}
              coins={
                room.coins_mode
                  ? { me, teammates: state.players.filter((p) => p.id !== me.id && p.id !== room.narrator_id && !p.is_spectator), now }
                  : undefined
              }
            />
          )}
          <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
            <CaseProgressMeter
              progress={progress?.puzzleId === puzzle.id ? progress : null}
              questions={state.questions}
              onPin={
                room.corkboard_mode && !me.is_spectator
                  ? async (questionId) => {
                      await pinQuestion(supabase, { roomId: room.id, playerId: me.id, questionId, x: 0.4 + Math.random() * 0.2, y: 0.4 + Math.random() * 0.2 }).catch(() => undefined);
                      setBoardOpen(true);
                    }
                  : undefined
              }
            />
            <section className="rounded-[10px] border-2 border-border bg-bg-secondary px-5 pb-2 pt-5">
              <h2 className="mb-1.5 font-display text-[22px] uppercase">{t("interrogationHeading", { count: state.questions.length })}</h2>
              <InterrogationLog supabase={supabase} roomId={room.id} round={room.round} questions={state.questions} narrating={false} hints={state.hints} />
            </section>
          </div>
          {!me.is_spectator && !isSaboteur && (
            <KnownCaseControl supabase={supabase} roomId={room.id} alreadyAsked={me.wants_skip_puzzle === puzzle.id} />
          )}
          <HintSnackbar latestHint={state.hints[state.hints.length - 1] ?? null} />
        </>
      )}

      {boardOpen && !narrating && (
        <CorkboardOverlay
          supabase={supabase}
          roomId={room.id}
          playerId={me.id}
          playerName={me.name}
          players={state.players}
          questions={state.questions}
          isHost={isHost}
          onClose={() => setBoardOpen(false)}
        />
      )}
    </PlayFrame>
  );
}
