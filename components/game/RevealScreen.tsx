"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import type { CaseProgress } from "@/types/case";
import type { CaseLogEntry } from "@/types/caseLog";
import type { Puzzle } from "@/types/puzzle";
import type { Room } from "@/types/room";
import { Button } from "@/components/ui/Button";
import { ReportCaseButton } from "@/components/ReportCaseButton";
import { SolutionReveal } from "./SolutionReveal";

/**
 * What everyone came for. Takes over the whole page for everybody at once and
 * stays until the host moves on: no clock, nothing on top of the text. The
 * host's button is fixed to the bottom so it's always in reach, and the page
 * has room below the text so the bar never covers it.
 */
export function RevealScreen({
  supabase,
  room,
  puzzle,
  progress,
  outcome,
  isHost,
  hostName,
  isLast,
  nextNarratorName,
  onContinue,
  isBusy,
  blockedReason,
  error,
  children,
}: {
  supabase: Client;
  room: Room;
  puzzle: Puzzle;
  progress: CaseProgress | null;
  outcome: CaseLogEntry | undefined;
  isHost: boolean;
  hostName: string;
  isLast: boolean;
  nextNarratorName: string | null;
  onContinue: () => void;
  isBusy: boolean;
  /** Set while something still has to finish first (the saboteur vote). */
  blockedReason?: string | null;
  error: string | null;
  children?: ReactNode;
}) {
  const t = useTranslations("RevealScreen");
  const topRef = useRef<HTMLDivElement>(null);

  // Everyone was somewhere else on the page; the reveal starts at the top.
  // Moving focus along makes screen readers start reading here too.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    topRef.current?.focus({ preventScroll: true });
  }, [puzzle.id]);

  const solved = outcome?.outcome === "solved";
  // Whoever solved it had the essentials, also if the Narrator was too caught
  // up in the moment to tick every box.
  const core = progress?.puzzleId === puzzle.id ? progress.facts.filter((f) => f.kind === "core").map((f) => ({ ...f, found: f.found || solved })) : [];
  const details = progress?.puzzleId === puzzle.id ? progress.facts.filter((f) => f.kind === "detail") : [];

  return (
    <div ref={topRef} tabIndex={-1} className="w-full max-w-2xl pb-36 outline-none">
      <SolutionReveal
        supabase={supabase}
        puzzle={puzzle}
        solved={solved}
        subtitle={
          solved
            ? outcome?.solver_name
              ? t("solvedBy", { name: outcome.solver_name })
              : t("solvedTogether")
            : t("unsolved")
        }
      />

      {(core.length > 0 || details.length > 0) && (
        <section className="mt-5 rounded-[10px] border-2 border-border bg-bg-secondary px-6 py-5 sm:px-8">
          <h2 className="font-display text-xl uppercase">{t("factsHeading")}</h2>
          <ul className="mt-3 flex flex-col gap-2.5">
            {[...core, ...details].map((fact) => (
              <li key={fact.position} className="flex gap-3 text-base leading-snug">
                <span aria-hidden="true" className={`font-display ${fact.found ? "text-paper" : "text-[#8c8578]"}`}>
                  {fact.found ? "✓" : "·"}
                </span>
                <span className={fact.found ? "font-bold" : "text-text-secondary"}>
                  {fact.text}
                  {fact.found && <span className="sr-only"> ({t("found")})</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {children && <div className="mt-5 flex flex-col gap-5">{children}</div>}

      <div className="mt-4 text-center">
        <ReportCaseButton target={{ roomId: room.id }} />
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-border bg-bg-primary px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto flex max-w-2xl flex-col gap-2">
          {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}
          {isHost ? (
            <>
              <Button className="w-full py-3.5 text-xl" onClick={onContinue} disabled={isBusy || !!blockedReason}>
                {isBusy ? t("busy") : isLast ? t("toResults") : t("nextCase")}
              </Button>
              <p className="text-center text-sm text-text-secondary">
                {blockedReason ?? (isLast ? (room.hardcore_mode && room.team_lives_remaining === 0 ? t("livesGone") : t("lastCase")) : nextNarratorName ? t("nextNarrator", { name: nextNarratorName }) : t("takeYourTime"))}
              </p>
            </>
          ) : (
            <p className="py-2 text-center text-base font-bold text-text-secondary">{t("waiting", { name: hostName })}</p>
          )}
        </div>
      </div>
    </div>
  );
}
