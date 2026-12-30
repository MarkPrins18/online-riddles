"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { getEveningRecap, type EveningRecap, type Mention } from "@/lib/game/recap";
import { generateRecapImage } from "@/lib/game/recapImage";
import { countMoment } from "@/lib/supabase/caseFlow";
import type { Client } from "@/lib/supabase/rpc";
import { getSiteHost, getSiteUrl, localizedPath } from "@/lib/siteUrl";
import type { Player } from "@/types/player";
import type { Puzzle } from "@/types/puzzle";
import type { Room } from "@/types/room";
import { RevealCard, StandingsList } from "@/components/ui/RevealCard";
import { Button } from "@/components/ui/Button";
import { ShareButton } from "@/components/ShareButton";
import { RematchControls } from "./RematchControls";

/**
 * The end of the evening. Reached on purpose (the host's tap after the last
 * reveal), so nothing slides over a solution. What the group did together
 * comes first; points only show up if they chose to play for them.
 */
export function FinalScreen({
  supabase,
  room,
  puzzle,
  players,
  isHost,
  playerName,
  onOneMore,
  isBusy,
  error,
}: {
  supabase: Client;
  room: Room;
  puzzle: Puzzle | null;
  players: Player[];
  isHost: boolean;
  playerName: string;
  onOneMore: () => void;
  isBusy: boolean;
  error: string | null;
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("FinalScreen");
  const [recap, setRecap] = useState<EveningRecap | null>(null);
  const [imageState, setImageState] = useState<"idle" | "busy" | "failed">("idle");

  useEffect(() => {
    let cancelled = false;
    getEveningRecap(supabase, room.id)
      .then((result) => !cancelled && setRecap(result))
      .catch(() => !cancelled && setRecap({ played: 0, solved: 0, questionsAsked: 0, cases: [], mentions: [] }));
    return () => {
      cancelled = true;
    };
  }, [supabase, room.id]);

  const outOfLives = room.hardcore_mode && room.team_lives_remaining === 0;
  const showScores = room.competitive || room.game_mode === "snippers";
  const ranked = [...players].filter((p) => !p.is_spectator).sort((a, b) => b.score - a.score);
  const headline = recap ? t("headline", { solved: recap.solved, played: recap.played }) : t("title");

  async function handleImage() {
    if (!recap) return;
    setImageState("busy");
    try {
      const blob = await generateRecapImage(recap, {
        headline,
        subline: t("subline", { players: players.length, questions: recap.questionsAsked }),
        stamp: t("stamp"),
        solved: t("solved"),
        unsolved: t("unsolved"),
        invite: t("imageInvite"),
        host: getSiteHost(),
        brand: ["DETECTIVE", "NIGHTS"],
      });
      if (!blob) throw new Error("no image");
      const file = new File([blob], "detective-nights.png", { type: "image/png" });
      countMoment(supabase, "evening_shared");
      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], text: `${headline}. ${getSiteUrl()}${localizedPath(locale, "/")}` });
          setImageState("idle");
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            setImageState("idle");
            return;
          }
        }
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setImageState("idle");
    } catch {
      setImageState("failed");
    }
  }

  function describe(mention: Mention): string {
    switch (mention.kind) {
      case "breakthrough":
        return t("mention_breakthrough", { name: mention.name, count: mention.count });
      case "sharpest":
        return t("mention_sharpest", { name: mention.name, text: mention.text });
      case "curious":
        return t("mention_curious", { name: mention.name, count: mention.count });
      case "wildest":
        return t("mention_wildest", { name: mention.name, text: mention.text });
      case "tellers":
        return t("mention_tellers", { name: mention.name });
    }
  }

  return (
    <div className="w-full max-w-2xl">
      <RevealCard
        label={outOfLives ? t("outOfLives") : t("label")}
        tone={outOfLives ? "danger" : "accent"}
        title={headline}
        subtitle={recap ? t("subline", { players: players.length, questions: recap.questionsAsked }) : undefined}
      >
        {recap && recap.cases.length > 0 && (
          <ul className="flex flex-col divide-y divide-dashed divide-[#3a3a3a]">
            {recap.cases.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0 text-base font-bold">{entry.puzzle_title}</span>
                <span
                  className={`shrink-0 px-2.5 py-0.5 font-display text-[15px] uppercase tracking-[0.04em] ${
                    entry.outcome === "solved" ? "bg-paper text-ink" : "border-2 border-[#5a5a5a] text-text-secondary"
                  }`}
                >
                  {entry.outcome === "solved" ? t("solved") : t("unsolved")}
                </span>
              </li>
            ))}
          </ul>
        )}

        {recap && recap.mentions.length > 0 && (
          <section className="mt-6">
            <h3 className="font-display text-xl uppercase">{t("mentions")}</h3>
            <ul className="mt-3 flex flex-col gap-3">
              {recap.mentions.map((mention) => (
                <li key={mention.kind} className="border-l-4 border-text-primary pl-3.5 text-base leading-snug">
                  <span className="block text-sm font-extrabold text-text-secondary">{t(`label_${mention.kind}`)}</span>
                  {describe(mention)}
                </li>
              ))}
            </ul>
          </section>
        )}

        {showScores && (
          <section className="mt-6">
            <h3 className="font-display text-xl uppercase">{t("standings")}</h3>
            <StandingsList players={ranked} />
          </section>
        )}

        {puzzle?.solution && (
          <details className="mt-6 rounded-lg border-2 border-border bg-bg-primary px-4 py-3">
            <summary className="min-h-8 cursor-pointer text-base font-bold">{t("lastSolution", { title: puzzle.title })}</summary>
            <p className="mt-2 text-base leading-relaxed text-text-primary/90">{puzzle.solution}</p>
          </details>
        )}
      </RevealCard>

      <div className="mt-5 flex flex-col gap-3">
        <RematchControls room={room} isHost={isHost} playerName={playerName} variant="primary" />
        {isHost && !outOfLives && (
          <Button variant="secondary" className="w-full py-3" onClick={onOneMore} disabled={isBusy}>
            {isBusy ? t("busy") : t("oneMore")}
          </Button>
        )}
        {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}
        {!isHost && !room.rematch_code && <p className="text-center text-base text-text-secondary">{t("waitForHost")}</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Button variant="secondary" onClick={handleImage} disabled={!recap || imageState === "busy"}>
            {imageState === "busy" ? t("imageBusy") : t("shareImage")}
          </Button>
          <ShareButton
            text={t("shareText", { headline })}
            url={`${getSiteUrl()}${localizedPath(locale, "/")}`}
            label={t("inviteOthers")}
            moment="evening_shared"
          />
        </div>
        {imageState === "failed" && <p role="alert" className="text-sm text-danger">{t("imageFailed")}</p>}
        <Button variant="ghost" onClick={() => router.push(localizedPath(locale, "/weekly"))}>
          {t("weekly")}
        </Button>
        <Button variant="ghost" onClick={() => router.push(localizedPath(locale, "/"))}>
          {t("home")}
        </Button>
      </div>
    </div>
  );
}
