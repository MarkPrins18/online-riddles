import { useTranslations } from "next-intl";
import { RevealCard, StandingsList } from "@/components/ui/RevealCard";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Player } from "@/types/player";
import type { Room } from "@/types/room";
import { Button } from "@/components/ui/Button";
import { SessionRecapPanel } from "./SessionRecapPanel";
import { ShareRecapButton } from "./ShareRecapButton";
import { RematchControls } from "./RematchControls";

/**
 * Terminal state when the team's shared lives (Hardcore modus) hit zero —
 * the whole session ends immediately, no "volgende zaak" available. Visual
 * counterpart to FinalScoreboard, but framed as a loss rather than a finish.
 */
export function GameOverScreen({
  supabase,
  room,
  players,
  isHost,
  playerName,
  onNewGame,
}: {
  supabase: SupabaseClient<Database>;
  room: Room;
  players: Player[];
  isHost: boolean;
  playerName: string;
  onNewGame: () => void;
}) {
  const ranked = [...players].sort((a, b) => b.score - a.score);
  const t = useTranslations("GameOverScreen");

  return (
    <RevealCard tone="danger" label={t("gameOver")} title={t("heading")} subtitle={t("subtitle")}>
      <StandingsList players={ranked} />

      <SessionRecapPanel supabase={supabase} roomId={room.id} bare />

      <div className="mt-8">
        <ShareRecapButton supabase={supabase} roomId={room.id} players={players} />
      </div>

      {/* No "another round" here — the lives are gone — so the rematch is
          the main way to keep playing, and gets the primary button. */}
      <div className="mt-3">
        <RematchControls room={room} isHost={isHost} playerName={playerName} variant="primary" />
      </div>

      {isHost && (
        <Button variant="secondary" className="mt-3 w-full py-3" onClick={onNewGame}>
          {t("newGame")}
        </Button>
      )}
    </RevealCard>
  );
}
