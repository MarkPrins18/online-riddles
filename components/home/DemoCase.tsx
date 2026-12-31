"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { countMoment } from "@/lib/supabase/caseFlow";
import { Button } from "@/components/ui/Button";

type DemoQuestion = { q: string; a: "yes" | "no" };
const BADGE = { yes: "bg-paper text-ink", no: "bg-danger text-ink" } as const;

/**
 * The game, playable before you've signed up for anything. A case of its own
 * that isn't in the deck, so it spoils nothing, with answers that are true.
 */
export function DemoCase() {
  const t = useTranslations("Demo");
  const questions = t.raw("questions") as DemoQuestion[];
  const [asked, setAsked] = useState<number[]>([]);
  const [revealed, setRevealed] = useState(false);

  function reveal() {
    setRevealed(true);
    // Only counts for browsers that already have a session; the demo itself
    // should never be a reason to create one.
    countMoment(createClient(), "demo_finished");
  }

  return (
    <section aria-labelledby="demo-title" className="rounded-[14px] border-2 border-border bg-bg-secondary p-5 sm:p-7">
      <p className="text-sm font-extrabold text-text-secondary">{t("label")}</p>
      <h2 id="demo-title" className="mt-1 font-display text-3xl uppercase leading-[1.02] sm:text-4xl">{t("title")}</h2>
      <p className="mt-3 text-lg font-medium leading-relaxed">{t("story")}</p>

      <ul className="mt-4 flex flex-col gap-2" aria-live="polite">
        {questions.map((item, index) => {
          const isAsked = asked.includes(index);
          return (
            <li key={index}>
              <button
                type="button"
                disabled={isAsked || revealed}
                onClick={() => setAsked((current) => [...current, index])}
                className={`flex min-h-12 w-full items-center justify-between gap-3 rounded-lg border-2 px-4 py-2.5 text-left text-base font-bold leading-snug ${
                  isAsked ? "border-transparent bg-bg-primary" : "cursor-pointer border-border bg-bg-primary hover:border-accent"
                }`}
              >
                <span>{item.q}</span>
                {isAsked && (
                  <span className={`answer-stamp shrink-0 px-2.5 py-[3px] font-display text-[15px] uppercase [--stamp-rotate:0deg] ${BADGE[item.a]}`}>{t(item.a)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>

      {revealed ? (
        <div className="reveal-in mt-4 rounded-[10px] border-[3px] border-ink bg-paper p-5 text-ink" role="status">
          <p className="font-display text-xl uppercase">{t("solutionLabel")}</p>
          <p className="mt-1.5 text-lg font-medium leading-relaxed">{t("solution")}</p>
        </div>
      ) : (
        <Button variant="secondary" className="mt-4 min-h-12 w-full" disabled={asked.length === 0} onClick={reveal}>
          {asked.length === 0 ? t("askFirst") : t("reveal")}
        </Button>
      )}
    </section>
  );
}
