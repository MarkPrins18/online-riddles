"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";
import { startRematch } from "@/lib/lobby/rematch";
import { joinRoomByCode } from "@/lib/lobby/joinByCode";
import { getStoredPlayerId, storePlayerId } from "@/lib/session";
import { getErrorMessage } from "@/lib/errors";
import type { Room } from "@/types/room";

/**
 * End-screen rematch: the host starts a new room with the same settings and
 * fresh scores; everyone else gets a "join the rematch" button as soon as
 * the old room's rematch_code arrives over realtime. Joining is a click,
 * not an automatic redirect — someone who's done for the night just leaves.
 */
export function RematchControls({
  room,
  isHost,
  playerName,
  variant = "secondary",
}: {
  room: Room;
  isHost: boolean;
  playerName: string;
  variant?: "primary" | "secondary";
}) {
  const router = useRouter();
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("RematchControls");
  const rematchCode = room.rematch_code;

  async function handleStart() {
    setIsWorking(true);
    setError(null);
    try {
      const code = await startRematch(room, playerName);
      router.push(`/room/${code}`);
    } catch (err) {
      setError(getErrorMessage(err, t("startError")));
      setIsWorking(false);
    }
  }

  async function handleJoin(code: string) {
    // Already seated there (came back to this screen, or double-clicked
    // across a re-render) — just go, instead of adding a second player row.
    if (getStoredPlayerId(code)) {
      router.push(`/room/${code}`);
      return;
    }

    setIsWorking(true);
    setError(null);
    try {
      const result = await joinRoomByCode(playerName, code);
      if (result.status === "joined") {
        storePlayerId(result.room.code, result.playerId);
        router.push(`/room/${result.room.code}`);
        return;
      }
      setError(result.status === "full" ? t("roomFull") : t("roomGone"));
    } catch (err) {
      setError(getErrorMessage(err, t("joinError")));
    }
    setIsWorking(false);
  }

  if (!rematchCode && !isHost) return null;

  return (
    <div className="flex w-full flex-col gap-2">
      {rematchCode ? (
        <Button className="w-full py-3" onClick={() => handleJoin(rematchCode)} disabled={isWorking}>
          {isWorking ? t("joining") : isHost ? t("goToRematch") : t("join")}
        </Button>
      ) : (
        <Button variant={variant} className="w-full py-3" onClick={handleStart} disabled={isWorking}>
          {isWorking ? t("starting") : t("start")}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-sm font-bold text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
