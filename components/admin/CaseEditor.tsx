"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  addPlaytest, discardDraft, getCaseFile, publishDraft, removePlaytest, saveDraft, setCaseState, setDraftStatus,
  type CaseData, type CaseFile, type CaseKind,
} from "@/lib/supabase/admin";
import { guessingOdds } from "@/lib/content/guessing";
import { validateCases, type AnyCase, type WeeklyCaseFile } from "@/lib/content/schema";
import { TellerView } from "@/components/cases/TellerView";
import { Button } from "@/components/ui/Button";
import { CaseFields } from "./CaseFields";
import { emptyCase } from "./emptyCase";
import { dayLabel, FIELD, KIND, momentLabel, problemText, STATE } from "./labels";

/** Runs the same check as `npm run cases:check`, on something that may be half finished. */
function problemsOf(data: CaseData): string[] {
  try {
    const review = { status: "edited", twist: "-", clue: "-", alternative: "-", proof: "-", traps: "-", path: "-" };
    // Planning happens on the calendar, so a weekly case may still lack its date here.
    const complete = { publishOn: "2027-01-04", number: 1, ...data, review } as unknown as AnyCase;
    return validateCases([complete]).map((p) => p.message);
  } catch {
    return ["De zaak mist nog onderdelen"];
  }
}

export function CaseEditor({ address }: { address: string }) {
  const newKind = address.startsWith("nieuw-") ? (address.slice(6) as CaseKind) : null;
  const [file, setFile] = useState<CaseFile | null>(null);
  const [data, setData] = useState<CaseData | null>(() => (newKind ? emptyCase(newKind) : null));
  const [saved, setSaved] = useState<string>("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);

  const load = useCallback(async () => {
    if (newKind) return;
    try {
      const id = address.startsWith("concept-") ? { draftId: address.slice(8) } : { puzzleId: address };
      const result = await getCaseFile(createClient(), id);
      if (!result) return setError("Deze zaak bestaat niet meer.");
      const current = result.draft?.data ?? result.live!;
      setFile(result);
      setData(current);
      setSaved(JSON.stringify(current) + (result.draft?.note ?? ""));
      setNote(result.draft?.note ?? "");
    } catch (e) {
      setError(problemText(e));
    }
  }, [address, newKind]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the await inside load()
    void load();
  }, [load]);

  const problems = useMemo(() => (data ? problemsOf(data) : []), [data]);
  const dirty = data !== null && JSON.stringify(data) + note !== saved;

  // Closing the tab with unsaved work asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function run(action: () => Promise<string | void>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage(text);
    } catch (e) {
      setError(problemText(e));
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p role="status" className="text-base text-text-secondary">{error ?? "Laden..."}</p>;
  const db = createClient();
  const kind = data.kind;
  const draft = file?.draft ?? null;
  const nl = data.nl as { title: string; scenario: string; solution: string; hints: string[]; facts?: Array<{ kind: string; text: string }> };

  /** Saves and returns the draft as it now is in the database. */
  async function save(): Promise<{ id: string; version: number }> {
    if (!dirty && draft) return draft;
    const result = await saveDraft(db, { data: data!, draftId: draft?.id ?? null, puzzleId: file?.puzzleId ?? null, version: draft?.version ?? null, note });
    setSaved(JSON.stringify(data) + note);
    if (newKind) window.location.hash = `zaak/concept-${result.id}`;
    else await load();
    return result;
  }
  const publish = () => run(async () => {
    const current = await save();
    const id = await publishDraft(db, current.id, current.version);
    if (file?.puzzleId) await load();
    else window.location.hash = `zaak/${id}`;
    return kind === "weekly" && !file?.publishAt ? "Goedgekeurd. Kies nu een maandag bij Weekplanning." : "Gepubliceerd.";
  });
  const state = (action: "online" | "offline" | "open" | "closed", text: string) => run(async () => {
    await setCaseState(db, file!.puzzleId!, action);
    await load();
    return text;
  });

  if (preview) {
    return (
      <TellerView
        title={nl.title} scenario={nl.scenario} onLeave={() => setPreview(false)}
        sheet={{
          solution: nl.solution,
          core: (nl.facts ?? []).map((f, position) => ({ ...f, position })).filter((f) => f.kind === "core"),
          details: (nl.facts ?? []).map((f, position) => ({ ...f, position })).filter((f) => f.kind !== "core"),
          hints: nl.hints.map((text, position) => ({ position, text })),
        }}
        afterReveal={<Button onClick={() => setPreview(false)}>Terug naar bewerken</Button>}
      />
    );
  }

  return (
    <div className="pb-32">
      <p className="text-base font-bold text-text-secondary">
        <a href="#zaken" className="underline underline-offset-4 hover:text-accent">Zaken</a> / {KIND[kind]}
        {file && ` / ${STATE[file.state]}`}
        {file?.publishAt && kind === "weekly" && ` / ${dayLabel(file.publishAt.slice(0, 10))}`}
        {draft && ` / concept van ${momentLabel(draft.updatedAt)}`}
      </p>
      <h1 className="mt-2 font-display text-4xl uppercase leading-none">{nl.title || "Nieuwe zaak"}</h1>
      {file && file.inUse > 0 && (
        <p className="mt-3 border-l-4 border-accent pl-3 text-base font-bold">
          {kind === "weekly"
            ? `${file.inUse} mensen zijn al aan deze zaak begonnen. Verander nu alleen taalfouten, geen antwoorden of volgorde.`
            : `Deze zaak ligt nu in ${file.inUse} ${file.inUse === 1 ? "kamer" : "kamers"} op tafel. Wijzigingen zijn daar meteen te zien.`}
        </p>
      )}

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <CaseFields data={data} onChange={setData} isNew={!file?.live} />

        <aside className="flex flex-col gap-5 lg:sticky lg:top-4 lg:self-start">
          <section className="rounded-[10px] border-2 border-border bg-bg-secondary p-5">
            <h2 className="font-display text-xl uppercase">Controle</h2>
            {problems.length === 0 ? <p className="mt-2 text-base">Technisch in orde.</p> : (
              <ul className="mt-2 list-disc pl-5 text-base">{[...new Set(problems)].slice(0, 12).map((p) => <li key={p}>{p}</li>)}</ul>
            )}
            {kind === "weekly" && problems.length === 0 && <Odds data={data} />}
            <p className="mt-3 text-sm text-text-secondary">Of hij goed is, moet een mens beoordelen: verrast de oplossing, is er een eerlijke aanwijzing en past geen andere verklaring beter?</p>
            {kind === "classic" && <Button variant="secondary" className="mt-3 w-full" onClick={() => setPreview(true)}>Bekijk hoe het speelt</Button>}
          </section>

          <section className="rounded-[10px] border-2 border-border bg-bg-secondary p-5">
            <label className="flex flex-col gap-2 font-display text-xl uppercase">
              Notitie
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="Voor de beoordelaar" className={`${FIELD} font-sans normal-case`} />
            </label>
          </section>

          {file?.puzzleId && (
            <section className="flex flex-col gap-2.5 rounded-[10px] border-2 border-border bg-bg-secondary p-5">
              <h2 className="font-display text-xl uppercase">Status</h2>
              <p className="text-base">{STATE[file.state]}{file.reviewStatus === "playtested" ? ", door echte groepen getest" : ""}</p>
              {file.state === "offline" || file.state === "suspended"
                ? <Button variant="secondary" disabled={busy} onClick={() => state("online", "Staat weer online.")}>Zet online</Button>
                : <Button variant="secondary" disabled={busy} onClick={() => window.confirm("Offline halen? Kamers die hem nu spelen, maken hem gewoon af.") && state("offline", "Staat offline.")}>Haal offline</Button>}
              {kind === "classic" && file.live && (
                file.live.open
                  ? <Button variant="ghost" disabled={busy} onClick={() => state("closed", "Alleen nog in kamers.")}>Haal de openbare pagina weg</Button>
                  : <Button variant="ghost" disabled={busy} onClick={() => state("open", "Heeft nu een eigen pagina.")}>Geef een openbare pagina</Button>
              )}
              {kind === "classic" && file.live?.open === true && <a href={`/nl/cases/${file.live.slug}`} target="_blank" rel="noreferrer" className="text-base font-bold underline underline-offset-4">Bekijk de pagina</a>}
              <a
                href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data, null, 2))}`}
                download={`${String(data.slug)}.json`}
                className="text-base font-bold underline underline-offset-4"
              >
                Download als bestand
              </a>
              {kind === "weekly" && <a href="#planning" className="text-base font-bold underline underline-offset-4">Naar de weekplanning</a>}
            </section>
          )}

          {file?.puzzleId && <Playtests file={file} busy={busy} onRun={run} onChanged={load} />}

          {file && file.versions.length > 0 && (
            <details className="rounded-[10px] border-2 border-border bg-bg-secondary p-5">
              <summary className="cursor-pointer font-display text-xl uppercase">Vorige versies</summary>
              <ul className="mt-2">
                {file.versions.map((v) => (
                  <li key={v.id} className="flex items-center justify-between gap-3 border-b border-dashed border-[#3a3a3a] py-2 text-base last:border-b-0">
                    tot {momentLabel(v.replacedAt)}
                    <Button variant="ghost" onClick={() => { setData(v.data); setMessage("Oude versie geladen. Hij staat pas live als je publiceert."); }}>Terughalen</Button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-border bg-bg-primary px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={busy || (!dirty && !!draft)} onClick={() => run(async () => { await save(); return "Concept bewaard. Spelers zien er nog niets van."; })}>{busy ? "Bezig..." : dirty || !draft ? "Bewaar concept" : "Bewaard"}</Button>
          {draft?.status !== "review" && <Button variant="ghost" disabled={busy} onClick={() => run(async () => { const d = await save(); await setDraftStatus(db, d.id, "review"); if (!newKind) await load(); return "Klaargezet voor beoordeling."; })}>Zet klaar voor beoordeling</Button>}
          {draft?.status === "review" && <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await setDraftStatus(db, draft.id, "writing"); await load(); return "Terug naar de schrijver."; })}>Nog niet goed</Button>}
          <Button disabled={busy || problems.length > 0 || (!dirty && !draft)} onClick={publish}>{file?.live ? "Publiceer wijzigingen" : kind === "weekly" ? "Keur goed" : "Keur goed en publiceer"}</Button>
          {draft && <Button variant="ghost" disabled={busy} onClick={() => window.confirm("Dit concept weggooien? De versie die live staat blijft.") && run(async () => { await discardDraft(db, draft.id, draft.version); if (file?.live) await load(); else window.location.hash = "zaken"; return "Concept weggegooid."; })}>Gooi concept weg</Button>}
          <span aria-live="polite" className={`text-base font-bold ${error ? "text-danger" : ""}`}>{error ?? message}</span>
        </div>
      </div>
    </div>
  );
}

/** How often clicking around wins, so an editor sees it before players do. */
function Odds({ data }: { data: CaseData }) {
  const odds = useMemo(() => guessingOdds(data as unknown as WeeklyCaseFile, 1500), [data]);
  const percent = (n: number) => `${(n * 100).toFixed(1).replace(".", ",")}%`;
  return (
    <p className="mt-2 text-base">
      Willekeurig klikken wint {percent(odds.clicker)}. Wie het verhaal raadt maar niets onderzoekt, wint {percent(odds.hunch)}.
    </p>
  );
}

function Playtests({ file, busy, onRun, onChanged }: { file: CaseFile; busy: boolean; onRun: (action: () => Promise<string>) => Promise<void>; onChanged: () => Promise<void> }) {
  const [group, setGroup] = useState("");
  const [players, setPlayers] = useState("4");
  const [solved, setSolved] = useState(true);
  const [notes, setNotes] = useState("");
  return (
    <details className="rounded-[10px] border-2 border-border bg-bg-secondary p-5">
      <summary className="cursor-pointer font-display text-xl uppercase">Speeltests · {file.playtests.length} van 3</summary>
      <p className="mt-2 text-sm text-text-secondary">Alleen echte groepen. Na drie krijgt de zaak het label ‘getest’.</p>
      <ul className="mt-2 text-base">
        {file.playtests.map((t) => (
          <li key={t.id} className="flex items-start justify-between gap-2 border-b border-dashed border-[#3a3a3a] py-2">
            <span><b>{t.group}</b>, {t.players} spelers, {t.solved ? "opgelost" : "niet opgelost"}{t.notes ? `. ${t.notes}` : ""}</span>
            <button type="button" aria-label={`Verwijder de test van ${t.group}`} className="p-2 text-text-secondary hover:text-danger" disabled={busy}
              onClick={() => onRun(async () => { await removePlaytest(createClient(), t.id); await onChanged(); return "Speeltest verwijderd."; })}>✕</button>
          </li>
        ))}
      </ul>
      <form className="mt-3 flex flex-col gap-2" onSubmit={(event) => {
        event.preventDefault();
        void onRun(async () => {
          await addPlaytest(createClient(), file.puzzleId!, { group, players: Number(players), solved, minutes: null, fair: null, notes });
          setGroup("");
          setNotes("");
          await onChanged();
          return "Speeltest vastgelegd.";
        });
      }}>
        <input value={group} onChange={(e) => setGroup(e.target.value)} required maxLength={60} placeholder="Welke groep, zonder namen" aria-label="Welke groep" className={FIELD} />
        <label className="flex items-center justify-between gap-3 text-base">Spelers<input type="number" min={2} max={50} value={players} onChange={(e) => setPlayers(e.target.value)} className={`${FIELD} max-w-24`} /></label>
        <label className="flex min-h-11 items-center gap-3 text-base"><input type="checkbox" checked={solved} onChange={(e) => setSolved(e.target.checked)} className="h-5 w-5 accent-accent" />Opgelost</label>
        <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="Wat viel op?" aria-label="Wat viel op?" className={FIELD} />
        <Button type="submit" variant="secondary" disabled={busy || !group.trim()}>Leg vast</Button>
      </form>
    </details>
  );
}
