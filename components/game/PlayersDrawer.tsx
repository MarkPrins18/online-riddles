"use client";

import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import type { CaseLogEntry } from "@/types/caseLog";
import { Drawer } from "@/components/ui/Drawer";
import { LeaveRoomButton } from "@/components/lobby/LeaveRoomButton";
import { ScoreBoard } from "./ScoreBoard";
import { CaseLog } from "./CaseLog";
import { NarratorTakeoverControl } from "./NarratorTakeoverControl";

/**
 * Everything that used to live in the always-visible sidebar (scoreboard,
 * case log, narrator takeover, leave button) — same components, unchanged
 * internally, just opened on demand instead of taking up permanent desk
 * space.
 */
export function PlayersDrawer({
  supabase,
  roomId,
  roomCode,
  playerId,
  players,
  caseLog,
  isHost,
  showScores,
  canHandOver,
  narratorId,
  onlinePlayerIds,
  onKick,
  onClose,
}: {
  supabase: SupabaseClient<Database>;
  roomId: string;
  roomCode: string;
  playerId: string;
  players: Player[];
  caseLog: CaseLogEntry[];
  isHost: boolean;
  showScores: boolean;
  /** Host only, while a case is being told: pass the narrator role on by hand. */
  canHandOver: boolean;
  narratorId: string | null;
  onlinePlayerIds?: Set<string>;
  onKick?: (playerId: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations("PlayersDrawer");

  return (
    <Drawer title={t("title")} onClose={onClose}>
      <div className="flex flex-col gap-6">
        <div>
          <ScoreBoard players={players} showScores={showScores} onKick={onKick} onlinePlayerIds={onlinePlayerIds} myId={playerId} />
          {isHost && canHandOver && (
            <NarratorTakeoverControl
              supabase={supabase}
              roomId={roomId}
              players={players}
              currentNarratorId={narratorId}
              onlinePlayerIds={onlinePlayerIds}
            />
          )}
        </div>
        {caseLog.length > 0 && (
          <div className="border-t border-[#3a3a3a] pt-4">
            <CaseLog entries={caseLog} />
          </div>
        )}
        <LeaveRoomButton
          supabase={supabase}
          roomId={roomId}
          roomCode={roomCode}
          players={players}
          playerId={playerId}
        />
      </div>
    </Drawer>
  );
}
