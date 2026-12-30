"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import { extendRound, resolveCase } from "@/lib/supabase/caseFlow";
import { getErrorMessage } from "@/lib/errors";
import { isRoundTimeUp } from "@/lib/game/rounds";
import type { Room } from "@/types/room";
import { Button } from "@/components/ui/Button";

/**
 * Time's up. It used to reveal the solution by itself, often halfway someone's
 * best idea; now the narrator or host chooses between a bit more time and the
 * reveal.
 */
export function TimeUpBar({
  supabase,
  room,
  puzzleId,
  now,
  canDecide,
  narratorName,
}: {
  supabase: Client;
  room: Room;
  puzzleId: string;
  now: number;
  canDecide: boolean;
  narratorName: string | null;
}) {
  const locale = useLocale();
  const t = useTranslations("TimeUp");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!isRoundTimeUp(room.round_started_at, room.round_duration_seconds, now)) return null;

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="status" className="rounded-[10px] border-2 border-danger bg-bg-secondary p-4">
      <p className="text-lg font-bold">{t("heading")}</p>
      {canDecide ? (
        <div className="mt-3 flex flex-wrap gap-2.5">
          <Button disabled={busy} onClick={() => run(() => extendRound(supabase, room.id))}>{t("more")}</Button>
          <Button variant="secondary" disabled={busy} onClick={() => run(() => resolveCase(supabase, { roomId: room.id, puzzleId, solved: false, locale }))}>
            {t("reveal")}
          </Button>
        </div>
      ) : (
        <p className="mt-1 text-base text-text-secondary">{t("waiting", { name: narratorName ?? t("host") })}</p>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
