"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { listCases, type CaseKind, type CaseRow } from "@/lib/supabase/admin";
import { Button } from "@/components/ui/Button";
import { dayLabel, FIELD, KIND, problemText, STATE } from "./labels";

const STATES: Array<[string, string]> = [
  ["", "Alle zaken"], ["draft", "Met een concept"], ["reported", "Met een melding"], ["live", "Live"], ["planned", "Ingepland"], ["unplanned", "Zonder datum"], ["offline", "Offline"], ["suspended", "Offline na melding"],
];
const PAGE = 50;

export const caseAddress = (row: Pick<CaseRow, "puzzleId" | "draftId">) => `#zaak/${row.puzzleId ?? `concept-${row.draftId}`}`;

export function CaseList({ initialState }: { initialState: string | null }) {
  const [kind, setKind] = useState<CaseKind | "">("");
  const [state, setState] = useState(initialState ?? "");
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState<{ total: number; items: CaseRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // A short pause while typing, so not every letter is a query.
    const timer = setTimeout(() => {
      listCases(createClient(), { kind: kind || null, state: state || null, search, offset })
        .then((r) => {
          if (cancelled) return;
          setResult(r);
          setError(null);
        })
        .catch((e) => !cancelled && setError(problemText(e)));
    }, search ? 250 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [kind, state, search, offset]);

  const filter = (apply: () => void) => {
    apply();
    setOffset(0);
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-4xl uppercase">Zaken</h1>
        <div className="flex flex-wrap gap-2">
          {(["classic", "witness", "weekly"] as const).map((k) => (
            <a key={k} href={`#zaak/nieuw-${k}`} className="inline-flex min-h-11 items-center rounded-lg border-2 border-text-primary px-4 font-display uppercase tracking-wide hover:bg-text-primary hover:text-ink">+ {KIND[k]}</a>
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
        <input type="search" value={search} onChange={(e) => filter(() => setSearch(e.target.value))} placeholder="Zoek op titel" aria-label="Zoek op titel" className={FIELD} />
        <select value={kind} onChange={(e) => filter(() => setKind(e.target.value as CaseKind | ""))} aria-label="Soort" className={FIELD}>
          <option value="">Alle soorten</option>
          {Object.entries(KIND).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select value={state} onChange={(e) => filter(() => setState(e.target.value))} aria-label="Status" className={FIELD}>
          {STATES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="mt-4 text-base font-bold text-danger">{error}</p>}
      <p role="status" className="mt-4 text-sm text-text-secondary">{result ? `${result.total} ${result.total === 1 ? "zaak" : "zaken"}` : "Laden..."}</p>
      <ul className="mt-1">
        {result?.items.map((row) => (
          <li key={row.puzzleId ?? row.draftId}>
            <a href={caseAddress(row)} className="grid min-h-14 gap-x-4 gap-y-0.5 border-b border-dashed border-[#3a3a3a] py-3 hover:text-accent sm:grid-cols-[1fr_auto] sm:items-center">
              <span className="text-lg font-bold leading-snug">{row.title}</span>
              <span className="flex flex-wrap items-center gap-x-3 text-sm font-bold text-text-secondary">
                {row.reports > 0 && <span className="bg-danger px-2 text-ink">{row.reports} gemeld</span>}
                {row.draftStatus && <span className="border border-dashed border-text-primary px-2 text-text-primary">{row.draftStatus === "review" ? "Te beoordelen" : "Concept"}</span>}
                <span>{KIND[row.kind]}</span>
                <span>{STATE[row.state]}{row.state === "planned" && row.publishAt ? ` ${dayLabel(row.publishAt.slice(0, 10))}` : ""}</span>
                {row.open && <span>Vertelkaart</span>}
                {row.reviewStatus === "playtested" && <span>Getest</span>}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {result && result.total > PAGE && (
        <div className="mt-5 flex items-center justify-center gap-4">
          <Button variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Vorige</Button>
          <span className="text-base tabular-nums">{offset + 1} tot {Math.min(offset + PAGE, result.total)}</span>
          <Button variant="secondary" disabled={offset + PAGE >= result.total} onClick={() => setOffset(offset + PAGE)}>Volgende</Button>
        </div>
      )}
    </>
  );
}
