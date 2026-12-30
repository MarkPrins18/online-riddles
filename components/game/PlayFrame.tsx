"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import type { GameState } from "@/lib/game/reducer";
import type { Player } from "@/types/player";
import type { Room } from "@/types/room";
import { createKickHandler } from "@/lib/game/membership";
import { ClaimHostBanner } from "@/components/ClaimHostBanner";
import { ChatDrawer } from "./ChatDrawer";
import { ChatIconButton } from "./ChatIconButton";
import { ChatPanel } from "./ChatPanel";
import { PlayersDrawer } from "./PlayersDrawer";
import { PlayersPanel } from "./PlayersPanel";
import { PlayersStrip } from "./PlayersStrip";
import { TeamLivesDisplay } from "./TeamLivesDisplay";
import { Timer } from "./Timer";

/**
 * The frame around a case being played: which case, how long, who's here, and
 * the team chat. Chat has its own column on wide screens and sits behind one
 * button on a phone, because most groups are talking anyway.
 */
export function PlayFrame({
  supabase,
  state,
  room,
  me,
  now,
  isLive,
  narrating,
  roleLabel,
  actions,
  children,
}: {
  supabase: Client;
  state: GameState;
  room: Room;
  me: Player;
  now: number;
  isLive: boolean;
  /** Narrators can read the team chat, but not write in it. */
  narrating: boolean;
  roleLabel: string | null;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("GamePlayClient");
  const [playersOpen, setPlayersOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatSeen, setChatSeen] = useState(() => state.chatMessages.length);
  const isHost = me.id === room.host_id;
  const showScores = room.competitive;
  const chatProps = {
    supabase,
    roomId: room.id,
    playerId: me.id,
    playerName: me.name,
    chatMessages: state.chatMessages,
    chatReactions: state.chatReactions,
    narrating,
  };

  return (
    <div className="w-full max-w-[1220px]">
      <div className="mb-3 flex flex-col gap-3 empty:hidden">
        {!isLive && (
          <p role="status" className="rounded-[10px] border-2 border-danger bg-bg-secondary px-4 py-3 text-base font-bold">{t("reconnecting")}</p>
        )}
        <ClaimHostBanner
          supabase={supabase}
          roomId={room.id}
          players={state.players}
          hostId={room.host_id}
          onlinePlayerIds={state.onlinePlayerIds}
          playerId={me.id}
        />
      </div>

      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pb-4 pt-1">
        <div className="min-w-0">
          <p className="font-display text-[26px] uppercase leading-none">
            {t("caseOf", { round: room.round + 1 })}
            {room.round < room.max_rounds && <span className="text-[#a39b8b]"> {t("caseOfTotal", { total: room.max_rounds })}</span>}
          </p>
          {roleLabel && <p className="mt-1.5 text-sm font-bold text-text-secondary">{roleLabel}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {room.hardcore_mode && room.team_lives_remaining !== null && room.team_lives_total !== null && (
            <TeamLivesDisplay remaining={room.team_lives_remaining} total={room.team_lives_total} />
          )}
          {room.round_started_at && room.round_duration_seconds !== null && (
            <Timer startedAt={room.round_started_at} now={now} durationSeconds={room.round_duration_seconds} />
          )}
          {actions}
          <div className="xl:hidden">
            <PlayersStrip players={state.players} narratorId={room.narrator_id} onOpen={() => setPlayersOpen(true)} />
          </div>
          <ChatIconButton
            compact
            className="xl:hidden"
            unreadCount={Math.max(0, state.chatMessages.length - chatSeen)}
            onClick={() => {
              setChatOpen(true);
              setChatSeen(state.chatMessages.length);
            }}
          />
        </div>
      </header>

      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start xl:gap-6">
        <div className="flex min-w-0 flex-col gap-5">{children}</div>
        <aside className="hidden flex-col gap-5 xl:sticky xl:top-6 xl:flex xl:max-h-[calc(100vh-3rem)]">
          <PlayersPanel
            players={state.players}
            narratorId={room.narrator_id}
            playerId={me.id}
            showScores={showScores}
            onOpenDetails={() => setPlayersOpen(true)}
          />
          <ChatPanel {...chatProps} className="min-h-0" />
        </aside>
      </div>

      {playersOpen && (
        <PlayersDrawer
          supabase={supabase}
          roomId={room.id}
          roomCode={room.code}
          playerId={me.id}
          players={state.players}
          caseLog={state.caseLog}
          isHost={isHost}
          showScores={showScores}
          canHandOver={isHost && room.status === "playing" && room.game_mode === "classic"}
          narratorId={room.narrator_id}
          onlinePlayerIds={state.onlinePlayerIds}
          onKick={isHost ? createKickHandler(supabase, state.players) : undefined}
          onClose={() => setPlayersOpen(false)}
        />
      )}
      {chatOpen && (
        <ChatDrawer
          {...chatProps}
          onClose={() => {
            setChatOpen(false);
            setChatSeen(state.chatMessages.length);
          }}
        />
      )}
    </div>
  );
}
