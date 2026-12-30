"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import { NO_SUITABLE_CASES, NOT_ENOUGH_PLAYERS, rpcErrorCode } from "@/lib/supabase/rpc";
import type { Player } from "@/types/player";
import type { Room, RoomSettingsInput } from "@/types/room";
import { beginCase, countFreshCases } from "@/lib/supabase/caseFlow";
import { updateRoomSettings } from "@/lib/supabase/rooms";
import { countExtraRules, MIN_PLAYERS } from "@/lib/game/settings";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";

/**
 * The host's one button, always at the bottom of the screen. Says in one line
 * what they're about to start, and is honest if this group has already seen
 * everything that fits.
 */
export function StartBar({
  supabase,
  room,
  players,
  settings,
  narratorId,
  onAdjust,
}: {
  supabase: Client;
  room: Room;
  players: Player[];
  settings: RoomSettingsInput;
  narratorId: string | null;
  onAdjust: () => void;
}) {
  const router = useRouter();
  const t = useTranslations("StartBar");
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stock, setStock] = useState<{ total: number; fresh: number } | null>(null);

  const minPlayers = MIN_PLAYERS[settings.gameMode];
  const missing = minPlayers - players.length;
  const filterKey = [settings.gameMode, settings.moodFilter, settings.packThemeFilter.join(), settings.communityPackIds?.join() ?? "all", players.length].join("|");

  useEffect(() => {
    let cancelled = false;
    countFreshCases(supabase, room.id, {
      gameMode: settings.gameMode,
      moodFilter: settings.moodFilter,
      themeIds: settings.packThemeFilter,
      communityPackIds: settings.communityPackIds,
    })
      .then((result) => !cancelled && setStock(result))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // filterKey stands in for the individual filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, room.id, filterKey]);

  async function handleStart() {
    setIsStarting(true);
    setError(null);
    try {
      await updateRoomSettings(supabase, room.id, settings);
      await beginCase(supabase, room.id, "start", { narratorId });
      router.push(`/room/${room.code}/play`);
    } catch (err) {
      const reason = rpcErrorCode(err);
      setError(reason === NO_SUITABLE_CASES ? t("noCases") : reason === NOT_ENOUGH_PLAYERS ? t("tooFew") : getErrorMessage(err, t("error")));
      setIsStarting(false);
    }
  }

  const extra = countExtraRules(settings);
  const summary = [
    settings.gameMode === "witness" ? t("witness") : null,
    t("cases", { count: settings.maxRounds }),
    settings.roundDurationSeconds ? t("minutes", { count: settings.roundDurationSeconds / 60 }) : t("noClock"),
    extra > 0 ? t("extraRules", { count: extra }) : null,
  ].filter(Boolean).join(" · ");
  const notice = room.queued_puzzle_id
    ? t("queued")
    : stock && stock.total > 0 && stock.fresh === 0
      ? t("allSeen")
      : stock && stock.fresh < settings.maxRounds
        ? t("fewLeft", { count: stock.fresh })
        : null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-border bg-bg-primary/95 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3">
      <div className="mx-auto flex max-w-2xl flex-col gap-2">
        {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-sm font-bold text-text-secondary">{summary}</p>
          <button type="button" onClick={onAdjust} className="min-h-11 shrink-0 cursor-pointer px-1 text-sm font-extrabold underline underline-offset-4 hover:text-accent">
            {t("adjust")}
          </button>
        </div>
        <Button onClick={handleStart} disabled={isStarting || missing > 0} className="w-full py-3.5 text-2xl">
          {isStarting ? t("starting") : missing > 0 ? t("waitingFor", { count: missing }) : t("start")}
        </Button>
        {notice && <p className="text-center text-sm text-text-secondary">{notice}</p>}
      </div>
    </div>
  );
}
