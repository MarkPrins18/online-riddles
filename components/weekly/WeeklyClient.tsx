"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { WeeklyCase } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { getWeeklyCase, playWeeklyCase } from "@/lib/supabase/cards";
import { answerTrail, verdictFor } from "@/lib/game/weekly";
import { getSiteUrl, localizedPath } from "@/lib/siteUrl";
import { Button } from "@/components/ui/Button";
import { CaseLabels } from "@/components/CaseLabels";
import { ReportButton } from "@/components/ReportButton";
import { ShareButton } from "@/components/ShareButton";
import { TableStartButton } from "@/components/cases/TableStartButton";

const BADGE = { yes: "bg-paper text-ink", no: "bg-danger text-ink", irrelevant: "border-2 border-[#5a5a5a] text-text-secondary" } as const;

type Pick = { answer?: number; proof?: number };
const picksFrom = (lastTry: number[] | null): Record<number, Pick> =>
  Object.fromEntries((lastTry ?? []).flatMap((_, i, all) => (i % 2 === 0 ? [[i / 2, { answer: all[i], proof: all[i + 1] }]] : [])));

/**
 * Playing alone against fixed answers. You see questions, not answers: which
 * ones you spend is the game. The possible explanations stay out of sight
 * until you've asked a few, and every answer needs evidence from your own
 * questions. So a lucky hunch still has to be investigated.
 */
export function WeeklyClient({ initial, isLatest }: { initial: WeeklyCase; isLatest: boolean }) {
  const locale = useLocale();
  const t = useTranslations("Weekly");
  const [state, setState] = useState(initial);
  const [isSolving, setIsSolving] = useState(false);
  const [picks, setPicks] = useState<Record<number, Pick>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  // Pick up where this browser left off, if it has been here before.
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const mine = await getWeeklyCase(supabase, initial.slug, locale).catch(() => null);
      if (cancelled || !mine) return;
      setState(mine);
      setPicks(picksFrom(mine.progress.lastTry));
    });
    return () => {
      cancelled = true;
    };
  }, [initial.slug, locale]);

  async function play(action: "ask" | "hint" | "solve" | "give_up", value: number[] = []) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const next = await playWeeklyCase(supabase, state.slug, action, value, locale);
      if (next) setState(next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const { progress } = state;
  const asked = progress.asked.flatMap((position) => state.questions.filter((q) => q.position === position));
  const open = state.questions.filter((q) => !progress.asked.includes(q.position));
  const left = state.maxQuestions - progress.asked.length;
  const complete = state.theory.length > 0 && state.theory.every((q) => picks[q.position]?.answer !== undefined && picks[q.position]?.proof !== undefined);
  const attempt = state.theory.flatMap((q) => [picks[q.position]?.answer ?? -1, picks[q.position]?.proof ?? -1]);
  const sameAsBefore = progress.lastTry !== null && attempt.join() === progress.lastTry.join();
  const questionsToGo = Math.max(0, state.minQuestions - progress.asked.length);
  const pick = (position: number, patch: Pick) => setPicks((current) => ({ ...current, [position]: { ...current[position], ...patch } }));
  const verdict = verdictFor(progress);
  const url = `${getSiteUrl()}${localizedPath(locale, `/weekly/${state.slug}`)}`;

  return (
    <article className="mx-auto w-full max-w-2xl pt-4">
      <p className="text-base font-extrabold text-text-secondary">{t("number", { number: state.number ?? 0 })}</p>
      <h1 className="mt-2 font-display text-5xl uppercase leading-[0.98] sm:text-7xl">{state.title}</h1>
      <div className="mt-3"><CaseLabels card={state} /></div>
      <p className="mt-6 text-xl font-medium leading-[1.6] sm:text-2xl">{state.scenario}</p>

      {progress.finished ? (
        <section className="mt-8 rounded-[10px] border-2 border-t-[6px] border-border border-t-text-primary bg-bg-secondary p-6 sm:p-8">
          <span aria-hidden="true" className={`answer-stamp rounded-lg border-4 border-current px-3 py-0.5 font-display text-3xl uppercase tracking-[0.06em] [--stamp-rotate:-4deg] ${progress.solved ? "text-paper" : "text-danger"}`}>
            {progress.solved ? t("solvedStamp") : t("unsolvedStamp")}
          </span>
          <h2 className="mt-4 font-display text-3xl uppercase leading-tight">{t(`verdict_${verdict}`, { count: progress.asked.length })}</h2>
          <p className="mt-4 text-lg leading-relaxed">{state.solution}</p>
          <ul className="mt-5 flex flex-col gap-3 border-t-2 border-dashed border-[#3a3a3a] pt-4">
            {state.theory.map((q) => (
              <li key={q.position} className="text-base leading-snug">
                <span className="block text-text-secondary">{q.prompt}</span>
                <span className="font-bold">{q.correct !== null && q.options[q.correct]}</span>
                {q.proof && (
                  <span className="mt-1 block text-sm text-text-secondary">
                    {t("provenBy")} {state.questions.filter((x) => q.proof!.includes(x.position)).map((x) => x.text).join(" / ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-6 flex flex-col gap-3">
            <ShareButton
              variant="primary"
              text={`${progress.solved ? t("shareSolved", { number: state.number ?? 0, count: progress.asked.length }) : t("shareUnsolved", { number: state.number ?? 0 })}\n${answerTrail(asked)}`}
              url={url}
              label={t("share")}
              moment="weekly_shared"
            />
            <TableStartButton label={t("withFriends")} mood={state.familyFriendly ? "family" : "dark"} className="w-full" />
            <Link href="/weekly#archive" className="min-h-11 content-center text-center text-base font-bold text-text-secondary underline underline-offset-4 hover:text-accent">{t("earlier")}</Link>
          </div>
          {isLatest && state.nextAt && (
            <p className="mt-4 text-center text-base text-text-secondary">
              {t("next", { date: new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date(state.nextAt)) })}
            </p>
          )}
          <div className="mt-2 text-center"><ReportButton item={{ kind: "case", target: state.slug }} /></div>
        </section>
      ) : (
        <>
          {asked.length > 0 && (
            <section className="mt-8" aria-live="polite">
              <h2 className="font-display text-[22px] uppercase">{t("asked")}</h2>
              <ol className="mt-1">
                {asked.map((q) => (
                  <li key={q.position} className="reveal-in border-b border-dashed border-[#3a3a3a] py-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-base font-bold leading-snug">{q.text}</p>
                      {q.answer && <span className={`shrink-0 px-2.5 py-[3px] font-display text-[15px] uppercase tracking-[0.04em] ${BADGE[q.answer]}`}>{t(`answer_${q.answer}`)}</span>}
                    </div>
                    <p className="mt-1 text-base leading-snug text-text-primary/90">{q.reply}</p>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {!isSolving && (
            <section className="mt-8">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-display text-[22px] uppercase">{t("choose")}</h2>
                <p role="status" className="text-sm font-extrabold text-text-secondary">{t("left", { count: left })}</p>
              </div>
              {asked.length === 0 && <p className="mt-1 text-base text-text-secondary">{t("howTo", { max: state.maxQuestions })}</p>}
              {left > 0 ? (
                <ul className="mt-3 flex flex-col gap-2.5">
                  {open.map((q) => (
                    <li key={q.position}>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => play("ask", [q.position])}
                        className="min-h-12 w-full cursor-pointer rounded-lg border-2 border-border bg-bg-secondary px-4 py-3 text-left text-base font-bold leading-snug hover:border-accent disabled:cursor-wait disabled:opacity-60"
                      >
                        {q.text}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-base">{t("noneLeft")}</p>
              )}
            </section>
          )}

          {state.hints.map((hint, index) => (
            <p key={index} className="mt-4 rounded-[10px] border-2 border-dashed border-text-primary/60 p-4 text-base font-medium leading-snug">
              <span className="block text-sm font-extrabold text-text-secondary">{t("hint", { number: index + 1 })}</span>
              {hint}
            </p>
          ))}

          {isSolving ? (
            <form
              className="mt-8 rounded-[14px] border-2 border-border bg-bg-secondary p-5 sm:p-7"
              onSubmit={(event) => {
                event.preventDefault();
                if (complete && !sameAsBefore) play("solve", attempt);
              }}
            >
              <h2 className="font-display text-2xl uppercase">{t("explain")}</h2>
              <p className="mt-1 text-base text-text-secondary">{t("explainHelp")} {t("attempts", { count: state.maxAttempts - progress.attempts })}</p>
              {state.theory.map((q) => (
                <fieldset key={q.position} className="mt-6">
                  <legend className="text-lg font-bold leading-snug">{q.prompt}</legend>
                  <div className="mt-2.5 flex flex-col gap-2">
                    {q.options.map((option, index) => (
                      <label key={index} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 px-4 py-2.5 text-base leading-snug ${picks[q.position]?.answer === index ? "border-accent" : "border-border"}`}>
                        <input
                          type="radio"
                          name={`w-${q.position}`}
                          className="h-5 w-5 shrink-0 accent-accent"
                          checked={picks[q.position]?.answer === index}
                          onChange={() => pick(q.position, { answer: index })}
                        />
                        {option}
                      </label>
                    ))}
                  </div>
                  {picks[q.position]?.answer !== undefined && (
                    <label className="mt-3 flex flex-col gap-1.5 text-base font-bold">
                      {t("proofLabel")}
                      <select
                        value={picks[q.position]?.proof ?? ""}
                        onChange={(event) => pick(q.position, { proof: event.target.value === "" ? undefined : Number(event.target.value) })}
                        className={`min-h-12 w-full rounded-lg border-2 bg-bg-primary px-3 py-2.5 text-base font-medium ${picks[q.position]?.proof === undefined ? "border-border" : "border-accent"}`}
                      >
                        <option value="">{t("proofChoose")}</option>
                        {asked.map((x) => (
                          <option key={x.position} value={x.position}>{x.text} {x.answer && t(`answer_${x.answer}`)}</option>
                        ))}
                      </select>
                      {picks[q.position]?.proof !== undefined && (
                        <span className="border-l-4 border-text-primary pl-3 text-base font-medium leading-snug text-text-primary/90">
                          {asked.find((x) => x.position === picks[q.position]?.proof)?.reply}
                        </span>
                      )}
                      {sameAsBefore && progress.weakProof.includes(q.position) && <span className="font-bold text-accent">{t("weakProof")}</span>}
                    </label>
                  )}
                </fieldset>
              ))}
              {progress.feedback && sameAsBefore && (
                <p role="alert" className={`mt-5 border-l-4 pl-3 text-base font-bold ${progress.feedback === "answers" ? "border-danger" : "border-accent"}`}>
                  {t(`feedback_${progress.feedback}`)}
                </p>
              )}
              <div className="mt-6 flex flex-wrap gap-3">
                <Button type="submit" className="min-h-12 flex-1 text-xl" disabled={!complete || busy || sameAsBefore}>{busy ? t("busy") : t("submit")}</Button>
                <Button type="button" variant="ghost" onClick={() => setIsSolving(false)}>{left > 0 ? t("backToQuestions") : t("backToStory")}</Button>
              </div>
            </form>
          ) : (
            <div className="mt-6 flex flex-col gap-2.5">
              <Button className="min-h-14 text-xl" onClick={() => setIsSolving(true)} disabled={questionsToGo > 0}>{t("iKnow")}</Button>
              {questionsToGo > 0 && <p className="text-center text-base text-text-secondary">{t("askMore", { count: questionsToGo })}</p>}
              <div className="flex flex-wrap justify-center gap-x-4">
                {progress.hintsUsed < 2 && progress.asked.length > 0 && <Button variant="ghost" disabled={busy} onClick={() => play("hint")}>{t("takeHint")}</Button>}
                {progress.asked.length > 0 && (
                  <Button variant="ghost" disabled={busy} onClick={() => window.confirm(t("giveUpConfirm")) && play("give_up")}>{t("giveUp")}</Button>
                )}
              </div>
            </div>
          )}
          {error && <p role="alert" className="mt-3 text-sm text-danger">{t("error")}</p>}
        </>
      )}
    </article>
  );
}
