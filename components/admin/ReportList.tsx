"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { listReports, resolveReport, type ReportItem } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/Button";
import { momentLabel, problemText, REASON } from "./labels";

const KIND = { case: "Zaak", pack: "Pack van een speler", chat: "Chatbericht", player: "Spelersnaam" } as const;
const OUTCOME = { dismissed: "Niets aan de hand", removed: "Offline gehaald", fixed: "Afgehandeld" } as const;

/** Everything players reported, one item per thing: that's one decision, however many people sent it in. */
export function ReportList() {
  const [open, setOpen] = useState(true);
  const [result, setResult] = useState<{ total: number; items: ReportItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => listReports(createClient(), open).then(setResult).catch((e) => setError(problemText(e))), [open]);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(item: ReportItem, action: "dismiss" | "remove" | "fixed") {
    setBusy(true);
    setError(null);
    try {
      await resolveReport(createClient(), item, action);
      await load();
    } catch (e) {
      setError(problemText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl uppercase">Meldingen</h1>
        <div className="flex gap-2" role="group" aria-label="Welke meldingen">
          {[true, false].map((value) => (
            <button key={String(value)} type="button" aria-pressed={open === value} onClick={() => { setResult(null); setOpen(value); }}
              className={`min-h-11 cursor-pointer rounded-full border-2 px-4 text-base font-bold ${open === value ? "border-accent text-accent" : "border-border text-text-secondary"}`}>
              {value ? "Open" : "Afgehandeld"}
            </button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="mt-4 text-base font-bold text-danger">{error}</p>}
      {!result ? <p role="status" className="mt-5 text-base text-text-secondary">Laden...</p>
        : result.items.length === 0 ? <p role="status" className="mt-5 text-lg">{open ? "Geen open meldingen." : "Nog niets afgehandeld."}</p> : (
          <>
            <ul className="mt-5 flex flex-col gap-4">
              {result.items.map((item) => <ReportCard key={`${item.kind}-${item.targetId}`} item={item} open={open} busy={busy} onDecide={(action) => decide(item, action)} />)}
            </ul>
            {result.total > result.items.length && <p className="mt-4 text-base text-text-secondary">Nog {result.total - result.items.length} erna. Die komen tevoorschijn als je deze afhandelt.</p>}
          </>
        )}
    </>
  );
}

function ReportCard({ item, open, busy, onDecide }: { item: ReportItem; open: boolean; busy: boolean; onDecide: (action: "dismiss" | "remove" | "fixed") => void }) {
  const official = item.kind === "case" && !item.community;
  const gone = (item.kind === "case" && !item.content) || (item.kind === "pack" && !item.packId);
  // Chat and names are gone with their room within a day; what's left is to know about it.
  const fleeting = item.kind === "chat" || item.kind === "player";
  return (
    <li className="rounded-[10px] border-2 border-border bg-bg-secondary p-5">
      <p className="text-sm font-bold text-text-secondary">
        {KIND[item.kind]}{item.private ? ", alleen via een geheime link" : ""} · {item.count} {item.count === 1 ? "melding" : "meldingen"} · laatste {momentLabel(item.lastAt)}
        {item.offline && <span className="ml-2 bg-danger px-2 text-ink">staat offline</span>}
        {!open && item.resolution && <span className="ml-2">{OUTCOME[item.resolution]}</span>}
      </p>
      {fleeting ? (
        <p className="mt-2 text-lg font-medium"><b>{item.snapshot.name}</b>{item.snapshot.text ? `: ${item.snapshot.text}` : ""}</p>
      ) : (
        <h2 className="mt-1 text-xl font-bold">{item.content?.title ?? item.snapshot.title ?? "Verwijderd"}</h2>
      )}
      <ul className="mt-2 text-base">
        {item.details.map((d, i) => <li key={i}><b>{REASON[d.reason]}</b>{d.note ? `: ${d.note}` : ""}</li>)}
      </ul>
      {item.content && (
        <details className="mt-3">
          <summary className="min-h-9 cursor-pointer text-base font-bold">Lees de zaak</summary>
          <p className="mt-1 whitespace-pre-line text-base leading-relaxed">{item.content.scenario}</p>
          <p className="mt-2 whitespace-pre-line border-l-4 border-text-primary pl-3 text-base leading-relaxed">{item.content.solution}</p>
        </details>
      )}
      {open && (
        <div className="mt-4 flex flex-wrap gap-2.5">
          {official && <a href={`#zaak/${item.puzzleId}`} className="inline-flex min-h-11 items-center rounded-lg border-2 border-text-primary px-4 font-display uppercase tracking-wide hover:bg-text-primary hover:text-ink">Aanpassen</a>}
          {fleeting || gone ? (
            <Button disabled={busy} onClick={() => onDecide("fixed")}>Gezien</Button>
          ) : (
            <>
              <Button variant="secondary" disabled={busy} onClick={() => onDecide("dismiss")}>{item.offline ? "Niets aan de hand, zet terug" : "Niets aan de hand"}</Button>
              {official && <Button variant="secondary" disabled={busy} onClick={() => onDecide("fixed")}>Verbeterd</Button>}
              <Button variant="danger" disabled={busy} onClick={() => onDecide("remove")}>{item.offline ? "Laat offline" : "Haal offline"}</Button>
            </>
          )}
        </div>
      )}
    </li>
  );
}
