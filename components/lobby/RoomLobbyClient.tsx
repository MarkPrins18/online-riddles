"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { getStoredPlayerId } from "@/lib/session";
import { useGameState } from "@/lib/game/useGameState";
import { createKickHandler } from "@/lib/game/membership";
import { settingsFromRoom } from "@/lib/game/rematch";
import { DEFAULT_SETTINGS } from "@/lib/game/settings";
import type { NarratorSelection } from "@/lib/game/roles";
import type { RoomSettingsInput } from "@/types/room";
import { Card } from "@/components/ui/Card";
import { ClaimHostBanner } from "@/components/ClaimHostBanner";
import { HowToPlaySummary } from "@/components/HowToPlayButton";
import { RoomCodeDisplay } from "./RoomCodeDisplay";
import { PlayerList } from "./PlayerList";
import { NarratorPicker } from "./NarratorPicker";
import { RoomSettingsForm } from "./RoomSettingsForm";
import { StartBar } from "./StartBar";
import { JoinRoomForm } from "./JoinRoomForm";
import { LeaveRoomButton } from "./LeaveRoomButton";

const CARD_TITLE = "mb-3 font-display text-xl uppercase text-text-primary";

/**
 * Before the first case. For a guest arriving by link: who's inviting you,
 * your name, in. For the host: invite, see who's there, start. Settings are
 * folded away; the start button never leaves the screen.
 */
export function RoomLobbyClient({ code }: { code: string }) {
  const [playerId, setPlayerId] = useState(() => getStoredPlayerId(code));
  const locale = useLocale();
  const { state, supabase, isLive } = useGameState(code, playerId, locale);
  const router = useRouter();
  const [narrator, setNarrator] = useState<NarratorSelection>({ mode: "auto" });
  const [settings, setSettings] = useState<RoomSettingsInput>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const t = useTranslations("RoomLobbyClient");

  // A rematch room already has its settings; take them over once.
  const [seededRoomId, setSeededRoomId] = useState<string | null>(null);
  if (state.room && seededRoomId !== state.room.id) {
    setSeededRoomId(state.room.id);
    const stored = settingsFromRoom(state.room);
    if (stored) setSettings(stored);
  }

  const isMember = !!playerId && state.players.some((p) => p.id === playerId);
  const status = state.room?.status;
  useEffect(() => {
    // Members follow the game. Someone who still has to join stays here, also
    // when the game has already started.
    if (isMember && status && status !== "lobby") router.push(`/room/${code}/play`);
  }, [isMember, status, code, router]);

  function openSettings() {
    setSettingsOpen(true);
    requestAnimationFrame(() => settingsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  }

  if (state.error && !state.room) {
    return (
      <div className="flex flex-col items-start gap-4 py-10">
        <h1 className="font-display text-5xl uppercase">{t("goneTitle")}</h1>
        <p className="max-w-[34em] text-lg">{t("goneBody")}</p>
        <a href={locale === "nl" ? "/nl" : "/"} className="text-base font-bold underline underline-offset-4 hover:text-accent">{t("goneLink")}</a>
      </div>
    );
  }
  if (!state.room) return <p role="status" className="text-base text-text-secondary">{t("loadingRoom")}</p>;

  const { room, players } = state;
  const isHost = playerId === room.host_id;
  const hostName = players.find((p) => p.id === room.host_id)?.name;

  if (!isMember) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-6">
        <div>
          <h1 className="font-display text-5xl uppercase leading-[0.98] sm:text-6xl">{hostName ? t("inviteTitle", { name: hostName }) : t("joinHeading")}</h1>
          <p className="mt-3 text-lg text-text-primary/90">{room.status === "lobby" ? t("inviteBody") : t("inviteStarted")}</p>
        </div>
        <Card><JoinRoomForm presetCode={code} onJoined={setPlayerId} /></Card>
        {players.length > 0 && <p className="text-base text-text-secondary">{t("alreadyIn", { names: players.map((p) => p.name).join(", ") })}</p>}
        <HowToPlaySummary />
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-6 lg:flex-row lg:items-start ${isHost ? "pb-44" : "pb-6"}`}>
      <section className="flex min-w-0 flex-[1_1_0] flex-col gap-6 rounded-md border-2 border-border bg-bg-secondary px-6 py-7 sm:px-9 sm:py-9">
        <h1 className="font-display text-5xl uppercase leading-[0.95] sm:text-6xl">{t("coverTitle")}</h1>
        <RoomCodeDisplay code={room.code} />
      </section>

      <div className="flex min-w-0 flex-[1_1_0] flex-col gap-5">
        {!isLive && <p role="status" className="rounded-[10px] border-2 border-danger px-4 py-3 text-base font-bold">{t("reconnecting")}</p>}
        <ClaimHostBanner supabase={supabase} roomId={room.id} players={players} hostId={room.host_id} onlinePlayerIds={state.onlinePlayerIds} playerId={playerId} />
        <Card>
          <h2 className={CARD_TITLE}>{t("playersHeading", { count: players.length })}</h2>
          <PlayerList players={players} onKick={isHost ? createKickHandler(supabase, players) : undefined} onlinePlayerIds={state.onlinePlayerIds} />
          {!isHost && <p role="status" className="mt-4 text-base font-bold">{t("waitingForHost", { name: hostName ?? "" })}</p>}
        </Card>

        <HowToPlaySummary mode={settings.gameMode === "witness" ? "witness" : "classic"} />

        {isHost && (
          <div ref={settingsRef} className="scroll-mt-4">
            <details open={settingsOpen} onToggle={(e) => setSettingsOpen(e.currentTarget.open)} className="rounded-xl border-2 border-border bg-bg-secondary p-6">
              <summary className="cursor-pointer font-display text-xl uppercase">{t("settingsHeading")}</summary>
              <div className="mt-5 flex flex-col gap-7">
                <RoomSettingsForm supabase={supabase} value={settings} onChange={setSettings} playerCount={players.length} />
                {settings.gameMode === "classic" && !room.queued_puzzle_id && (
                  <NarratorPicker players={players} selection={narrator} onChange={setNarrator} />
                )}
              </div>
            </details>
          </div>
        )}
        <LeaveRoomButton supabase={supabase} roomId={room.id} roomCode={room.code} players={players} playerId={playerId!} />
      </div>

      {isHost && (
        <StartBar
          supabase={supabase}
          room={room}
          players={players}
          settings={settings}
          narratorId={narrator.mode === "manual" ? narrator.playerId : null}
          onAdjust={openSettings}
        />
      )}
    </div>
  );
}
