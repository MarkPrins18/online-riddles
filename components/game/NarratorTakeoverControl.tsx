"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import { claimNarrator } from "@/lib/supabase/players";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";

/**
 * Host-only: hand the storytelling to someone else. Tucked away among the
 * players for when the Narrator is there but not answering, and shown open in
 * NarratorGoneBanner when they dropped off. One button per candidate rather
 * than a <select>, so a long name wraps instead of getting clipped.
 */
export function NarratorTakeoverControl({
  supabase,
  roomId,
  players,
  currentNarratorId,
  onlinePlayerIds,
  alwaysOpen = false,
}: {
  supabase: SupabaseClient<Database>;
  roomId: string;
  players: Player[];
  currentNarratorId: string | null;
  /** Switching to an offline player wouldn't fix anything, so the list is
   * restricted to who Presence currently reports as connected. */
  onlinePlayerIds?: Set<string>;
  alwaysOpen?: boolean;
}) {
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("NarratorTakeoverControl");

  const candidates = players.filter(
    (p) => p.id !== currentNarratorId && !p.is_spectator && (!onlinePlayerIds || onlinePlayerIds.has(p.id))
  );
  if (candidates.length === 0) return null;

  async function handleTransfer(playerId: string) {
    setSavingId(playerId);
    setError(null);
    try {
      await claimNarrator(supabase, roomId, playerId);
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
    } finally {
      setSavingId(null);
    }
  }

  const choices = (
    <div className="mt-3 flex flex-col gap-2">
      {candidates.map((player) => (
        <Button
          key={player.id}
          variant="secondary"
          className="w-full whitespace-normal break-words"
          onClick={() => handleTransfer(player.id)}
          disabled={savingId !== null}
        >
          {savingId === player.id ? t("switching") : t("switchTo", { name: player.name })}
        </Button>
      ))}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );

  if (alwaysOpen) return choices;
  return (
    <details className="mt-4 border-t border-[#3a3a3a] pt-4">
      <summary className="cursor-pointer text-sm font-bold text-text-secondary">{t("summary")}</summary>
      {choices}
      <p className="mt-2 text-sm text-text-secondary">{t("note")}</p>
    </details>
  );
}
