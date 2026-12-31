"use client";

import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import type { Player } from "@/types/player";
import type { Room } from "@/types/room";
import { NarratorTakeoverControl } from "./NarratorTakeoverControl";

/**
 * The one person the case can't do without has dropped off. Everyone hears it
 * at once, and the host picks who tells the rest. Questions and facts stay;
 * the old Narrator can help tell once they're back.
 */
export function NarratorGoneBanner({ supabase, room, players, onlinePlayerIds, isHost }: {
  supabase: Client;
  room: Room;
  players: Player[];
  onlinePlayerIds: Set<string>;
  isHost: boolean;
}) {
  const t = useTranslations("NarratorGone");
  const narrator = players.find((p) => p.id === room.narrator_id);
  // An empty set means presence hasn't reported anything yet.
  if (!narrator || onlinePlayerIds.size === 0 || onlinePlayerIds.has(narrator.id)) return null;

  return (
    <div role="status" className="rounded-[10px] border-2 border-text-primary bg-bg-secondary p-4">
      <p className="text-base font-bold">{t("heading", { name: narrator.name })}</p>
      {isHost ? (
        <>
          <p className="mt-1 text-base text-text-secondary">{t("choose")}</p>
          <NarratorTakeoverControl supabase={supabase} roomId={room.id} players={players} currentNarratorId={room.narrator_id} onlinePlayerIds={onlinePlayerIds} alwaysOpen />
        </>
      ) : (
        <p className="mt-1 text-base text-text-secondary">{t("wait")}</p>
      )}
    </div>
  );
}
