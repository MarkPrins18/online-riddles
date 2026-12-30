"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { TellerSheet } from "@/types/case";
import { Button } from "@/components/ui/Button";

type Phase = "story" | "telling" | "reveal";

/**
 * One phone, one storyteller. Three moments, one screen each: read the story
 * out loud (nothing secret on it, so you can hold the phone up), tell it (the
 * solution, facts to tick, hints for when it goes quiet), and the reveal you
 * can turn around to show everyone.
 */
export function TellerView({
  title,
  scenario,
  sheet,
  afterReveal,
  onLeave,
}: {
  title: string;
  scenario: string;
  sheet: TellerSheet;
  /** What to do next, under the reveal: another case, share, report. */
  afterReveal: ReactNode;
  onLeave: () => void;
}) {
  const t = useTranslations("Teller");
  const [phase, setPhase] = useState<Phase>("story");
  const [found, setFound] = useState<Set<number>>(new Set());
  const [hintsShown, setHintsShown] = useState(0);
  const topRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    topRef.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
  }, [phase]);

  const foundCore = sheet.core.filter((f) => found.has(f.position)).length;
  const allFound = sheet.core.length > 0 && foundCore === sheet.core.length;
  const toggle = (position: number) =>
    setFound((current) => {
      const next = new Set(current);
      if (!next.delete(position)) next.add(position);
      return next;
    });

  const bar = (children: ReactNode) => (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-border bg-bg-primary/95 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3">
      <div className="mx-auto flex max-w-2xl gap-3">{children}</div>
    </div>
  );

  return (
    <div ref={topRef} tabIndex={-1} className="mx-auto w-full max-w-2xl pb-28 outline-none">
      {phase === "story" && (
        <>
          <p className="text-base font-bold text-text-secondary">{t("readAloud")}</p>
          <h1 className="mt-3 font-display text-5xl uppercase leading-[0.98] sm:text-7xl">{title}</h1>
          <p className="mt-6 text-2xl font-medium leading-[1.55] sm:text-3xl">{scenario}</p>
          {bar(<Button className="w-full py-3.5 text-xl" onClick={() => setPhase("telling")}>{t("storyRead")}</Button>)}
        </>
      )}

      {phase === "telling" && (
        <>
          <p className="text-base font-bold text-text-secondary">{t("onlyYou")}</p>
          <section className="mt-3 rounded-[10px] border-[3px] border-ink bg-paper p-5 text-ink">
            <h1 className="font-display text-3xl uppercase leading-none">{title}</h1>
            <p className="mt-3 text-lg font-medium leading-relaxed">{sheet.solution}</p>
          </section>
          <p className="mt-4 text-base leading-relaxed">{t("answerHelp")}</p>

          {sheet.core.length > 0 && (
            <section className="mt-6">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-[22px] uppercase">{t("facts")}</h2>
                <p role="status" className="text-sm font-extrabold text-text-secondary">{t("factCount", { found: foundCore, total: sheet.core.length })}</p>
              </div>
              <ul>
                {[...sheet.core, ...sheet.details].map((fact, index) => (
                  <li key={fact.position}>
                    {index === sheet.core.length && <p className="mt-4 text-sm font-extrabold text-text-secondary">{t("details")}</p>}
                    <label className="flex min-h-14 cursor-pointer items-center gap-3.5 border-b border-dashed border-[#3a3a3a] py-2.5 text-lg leading-snug">
                      <input type="checkbox" className="h-7 w-7 shrink-0 accent-paper" checked={found.has(fact.position)} onChange={() => toggle(fact.position)} />
                      <span className={found.has(fact.position) ? "font-bold" : ""}>{fact.text}</span>
                    </label>
                  </li>
                ))}
              </ul>
              {allFound && <p role="status" className="mt-4 border-l-4 border-accent pl-3 text-base font-bold">{t("allFound")}</p>}
            </section>
          )}

          {sheet.hints.length > 0 && (
            <section className="mt-6">
              <h2 className="font-display text-[22px] uppercase">{t("hints")}</h2>
              <p className="mt-1 text-base text-text-secondary">{t("hintsHelp")}</p>
              {sheet.hints.slice(0, hintsShown).map((hint, index) => (
                <p key={hint.position} className="mt-3 rounded-[10px] border-2 border-dashed border-text-primary/60 p-4 text-lg font-medium leading-snug">
                  <span className="block text-sm font-extrabold text-text-secondary">{t("hint", { number: index + 1 })}</span>
                  {hint.text}
                </p>
              ))}
              {hintsShown < sheet.hints.length && (
                <Button variant="secondary" className="mt-3" onClick={() => setHintsShown((n) => n + 1)}>
                  {hintsShown === 0 ? t("firstHint") : t("nextHint")}
                </Button>
              )}
            </section>
          )}
          <Button variant="ghost" className="mt-6" onClick={onLeave}>{t("leave")}</Button>
          {bar(
            <>
              <Button variant="secondary" className="shrink-0" onClick={() => setPhase("story")}>{t("backToStory")}</Button>
              <Button variant={allFound || sheet.core.length === 0 ? "primary" : "secondary"} className="flex-1 py-3 text-xl" onClick={() => setPhase("reveal")}>{t("reveal")}</Button>
            </>
          )}
        </>
      )}

      {phase === "reveal" && (
        <>
          <p className="text-base font-bold text-text-secondary">{t("turnAround")}</p>
          <span aria-hidden="true" className="answer-stamp mt-4 rounded-lg border-4 border-current px-3 py-0.5 font-display text-3xl uppercase tracking-[0.06em] text-paper [--stamp-rotate:-4deg]">
            {t("closed")}
          </span>
          <h1 className="mt-4 font-display text-5xl uppercase leading-[0.98]">{title}</h1>
          <p className="mt-5 text-2xl font-medium leading-[1.55]">{sheet.solution}</p>
          <div className="mt-8 flex flex-col gap-3">{afterReveal}</div>
        </>
      )}
    </div>
  );
}
