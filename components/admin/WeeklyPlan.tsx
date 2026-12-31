"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { getPlan, schedule, type PlanRow } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/Button";
import { dayLabel, FIELD, mondaysFrom, problemText } from "./labels";

const LEVEL: Record<string, string> = { easy: "makkelijk", medium: "gemiddeld", hard: "moeilijk" };

/**
 * One row per Monday, so a gap is something you see instead of something you
 * have to work out. A case publishes itself on its day; nobody has to be there.
 */
export function WeeklyPlan() {
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getPlan(createClient()).then(setPlan).catch((e) => setError(problemText(e))), []);
  useEffect(() => {
    void load();
  }, [load]);

  async function move(row: PlanRow, day: string | null) {
    setBusy(true);
    setError(null);
    try {
      await schedule(createClient(), row.puzzleId, day);
      await load();
    } catch (e) {
      setError(problemText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!plan) return <p role="status" className="text-base text-text-secondary">{error ?? "Laden..."}</p>;
  const today = new Date();
  const planned = plan.filter((row) => row.day);
  const lastDay = planned.length > 0 ? planned[planned.length - 1].day! : "";
  const weeks = Math.max(8, planned.filter((row) => row.state === "planned").length + 4);
  const upcoming = mondaysFrom(today, weeks);
  const byDay = new Map(planned.map((row) => [row.day!, row]));
  const free = mondaysFrom(today, 60).filter((day) => !byDay.has(day));
  const past = planned.filter((row) => row.state !== "planned").reverse();
  const unplanned = plan.filter((row) => !row.day);

  return (
    <>
      <h1 className="font-display text-4xl uppercase">Weekplanning</h1>
      <p className="mt-2 max-w-[42em] text-base text-text-secondary">
        Elke maandag om 6 uur ’s ochtends gaat de volgende zaak vanzelf live. {lastDay && `De planning loopt tot en met ${dayLabel(lastDay)}.`} Staat er een week niets, dan blijft de vorige zaak bovenaan staan.
      </p>
      {error && <p role="alert" className="mt-4 text-base font-bold text-danger">{error}</p>}

      {unplanned.length > 0 && (
        <section className="mt-6 rounded-[10px] border-2 border-text-primary bg-bg-secondary p-5">
          <h2 className="font-display text-2xl uppercase">Nog geen datum</h2>
          {unplanned.map((row) => (
            <div key={row.puzzleId} className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[#3a3a3a] py-3 last:border-b-0">
              <a href={`#zaak/${row.puzzleId}`} className="text-lg font-bold hover:text-accent">{row.title} <span className="text-sm text-text-secondary">{LEVEL[row.difficulty]}</span></a>
              <Button variant="secondary" disabled={busy} onClick={() => move(row, free[0])}>Zet op {dayLabel(free[0])}</Button>
            </div>
          ))}
        </section>
      )}

      <h2 className="mt-8 font-display text-2xl uppercase">Komende weken</h2>
      <ol className="mt-1">
        {upcoming.map((day) => {
          const row = byDay.get(day);
          return (
            <li key={day} className="grid min-h-16 items-center gap-x-5 gap-y-1 border-b border-dashed border-[#3a3a3a] py-2.5 sm:grid-cols-[13rem_1fr_15rem]">
              <span className="text-base font-bold text-text-secondary">{dayLabel(day)}</span>
              {row ? (
                <>
                  <a href={`#zaak/${row.puzzleId}`} className="text-lg font-bold hover:text-accent">{row.title} <span className="text-sm text-text-secondary">{LEVEL[row.difficulty]}</span></a>
                  <select value="" disabled={busy} aria-label={`Verplaats ${row.title}`} className={FIELD} onChange={(e) => e.target.value && move(row, e.target.value === "geen" ? null : e.target.value)}>
                    <option value="">Verplaatsen...</option>
                    <option value="geen">Haal van de planning</option>
                    {free.slice(0, 20).map((d) => <option key={d} value={d}>{dayLabel(d)}</option>)}
                  </select>
                </>
              ) : (
                <span className="text-base font-bold text-danger sm:col-span-2">Leeg</span>
              )}
            </li>
          );
        })}
      </ol>

      {past.length > 0 && (
        <>
          <h2 className="mt-8 font-display text-2xl uppercase">Al gespeeld</h2>
          <ul className="mt-1">
            {past.map((row) => (
              <li key={row.puzzleId} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1 border-b border-dashed border-[#3a3a3a] py-3">
                <a href={`#zaak/${row.puzzleId}`} className="text-lg font-bold hover:text-accent">{row.title}</a>
                <span className="text-sm font-bold text-text-secondary">
                  {dayLabel(row.day!)} · {row.started} begonnen · {row.finished > 0 ? `${Math.round((row.solved / row.finished) * 100)}% van ${row.finished} opgelost` : "nog niemand klaar"}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
