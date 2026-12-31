"use client";

import { useState, type ReactNode } from "react";
import type { CaseData } from "@/lib/supabase/admin";
import { LOCALES, TAGS, THEMES, type Locale } from "@/lib/content/schema";
import { Button } from "@/components/ui/Button";
import { FIELD } from "./labels";

type Json = Record<string, unknown>;
type Theory = { prompt: string; options: string[]; correct: number; proof?: number[] };
type Question = { text: string; answer: string; reply: string };
type Text = {
  title: string; scenario: string; solution: string; hints: string[];
  facts?: Array<{ kind: string; text: string }>;
  statements?: Array<{ role: string; text: string }>;
  questions?: Question[] | Theory[];
  theory?: Theory[];
};

const TAG: Record<string, string> = { death: "dood", grief: "rouw", illness: "ziekte", violence: "geweld", crime: "misdaad", accident: "ongeluk", addiction: "verslaving", "animal-harm": "dierenleed", fear: "dreiging" };
const LANGUAGE: Record<Locale, string> = { nl: "Nederlands", en: "Engels" };
const slugFrom = (title: string) => title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/**
 * Every field of a case, both languages side by side on a wide screen. What
 * has to be the same in both (which answer is right, what proves it, what
 * unlocks what) is set once and written to both, so they can't drift apart.
 */
export function CaseFields({ data, onChange, isNew }: { data: CaseData; onChange: (data: CaseData) => void; isNew: boolean }) {
  const [language, setLanguage] = useState<Locale>("nl");
  const set = (patch: Json) => onChange({ ...data, ...patch });
  const text = (locale: Locale) => data[locale] as Text;
  const setText = (locale: Locale, patch: Partial<Text>) => set({ [locale]: { ...text(locale), ...patch } });
  const theoryKey = data.kind === "weekly" ? "theory" : "questions";
  /** The same change in both languages. */
  const both = (change: (t: Text) => Partial<Text>, extra: Json = {}) => set({ ...extra, nl: { ...text("nl"), ...change(text("nl")) }, en: { ...text("en"), ...change(text("en")) } });
  const tags = data.tags as string[];
  const unlocks = (data.unlocks ?? {}) as Record<string, number[]>;
  const nlQuestions = data.kind === "weekly" ? (text("nl").questions as Question[]) : [];

  const select = (label: string, key: string, options: Array<[string, string]>) => (
    <label className="flex flex-col gap-1.5 text-base font-bold">{label}
      <select value={String(data[key] ?? "")} onChange={(e) => set({ [key]: e.target.value })} className={FIELD}>
        {options.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
      </select>
    </label>
  );
  const section = (title: string, help: string | null, children: ReactNode) => (
    <section>
      <h2 className="font-display text-2xl uppercase">{title}</h2>
      {help && <p className="mb-3 mt-1 max-w-[44em] text-base text-text-secondary">{help}</p>}
      <div className={`flex flex-col gap-5 ${help ? "" : "mt-3"}`}>{children}</div>
    </section>
  );
  /** One input per language: next to each other on a wide screen, one at a time on a phone. */
  const pair = (label: string, value: (t: Text) => string, write: (t: Text, v: string) => Partial<Text>, rows = 1) => (
    <div className="grid gap-3 lg:grid-cols-2">
      {LOCALES.map((locale) => (
        <label key={locale} className={`flex-col gap-1.5 text-base font-bold ${language === locale ? "flex" : "hidden lg:flex"}`}>
          <span>{label} <span className="text-sm text-text-secondary">{locale.toUpperCase()}</span></span>
          {rows > 1
            ? <textarea lang={locale} rows={rows} value={value(text(locale))} onChange={(e) => setText(locale, write(text(locale), e.target.value))} className={FIELD} />
            : <input lang={locale} value={value(text(locale))} onChange={(e) => setText(locale, write(text(locale), e.target.value))} className={FIELD} />}
        </label>
      ))}
    </div>
  );
  const at = <T,>(list: T[], index: number, patch: Partial<T>) => list.map((item, i) => (i === index ? { ...item, ...patch } : item));

  return (
    <div className="flex min-w-0 flex-col gap-10">
      <div className="flex gap-2 lg:hidden" role="group" aria-label="Taal">
        {LOCALES.map((locale) => (
          <button key={locale} type="button" aria-pressed={language === locale} onClick={() => setLanguage(locale)}
            className={`min-h-11 cursor-pointer rounded-full border-2 px-4 text-base font-bold ${language === locale ? "border-accent text-accent" : "border-border text-text-secondary"}`}>{LANGUAGE[locale]}</button>
        ))}
      </div>

      {section("Het verhaal", null, <>
        <div className="grid gap-3 lg:grid-cols-2">
          {LOCALES.map((locale) => (
            <label key={locale} className={`flex-col gap-1.5 text-base font-bold ${language === locale ? "flex" : "hidden lg:flex"}`}>
              <span>Titel <span className="text-sm text-text-secondary">{locale.toUpperCase()}</span></span>
              <input lang={locale} value={text(locale).title} className={FIELD}
                onChange={(e) => set({
                  [locale]: { ...text(locale), title: e.target.value },
                  // The address follows the Dutch title until the case is live; after that people have links to it.
                  ...(isNew && locale === "nl" && (data.slug === "" || data.slug === slugFrom(text("nl").title)) ? { slug: slugFrom(e.target.value) } : {}),
                })} />
            </label>
          ))}
        </div>
        {pair("Verhaal", (t) => t.scenario, (_, scenario) => ({ scenario }), 6)}
        {pair("Oplossing", (t) => t.solution, (_, solution) => ({ solution }), 6)}
      </>)}

      {data.kind === "classic" && section("Kernfeiten", "Wat de groep moet ontdekken: 2 tot 4. Extra feiten zijn leuk om te weten, maar niet nodig.", <>
        {text("nl").facts!.map((fact, i) => (
          <div key={i} className="flex flex-col gap-2 border-b border-dashed border-[#3a3a3a] pb-4">
            {pair(`Feit ${i + 1}`, (t) => t.facts![i]?.text ?? "", (t, v) => ({ facts: at(t.facts!, i, { text: v }) }))}
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex min-h-11 items-center gap-2.5 text-base"><input type="checkbox" className="h-5 w-5 accent-accent" checked={fact.kind === "core"} onChange={(e) => both((t) => ({ facts: at(t.facts!, i, { kind: e.target.checked ? "core" : "detail" }) }))} />Nodig om de zaak op te lossen</label>
              <Button variant="ghost" onClick={() => both((t) => ({ facts: t.facts!.filter((_, n) => n !== i) }))}>Verwijder</Button>
            </div>
          </div>
        ))}
        {text("nl").facts!.length < 7 && <Button variant="secondary" className="self-start" onClick={() => both((t) => ({ facts: [...t.facts!, { kind: "detail", text: "" }] }))}>Nog een feit</Button>}
      </>)}

      {data.kind === "witness" && section("Getuigen", "Precies acht. Elke verklaring moet ergens voor nodig zijn, en niemand liegt.", text("nl").statements!.map((_, i) => (
        <div key={i} className="flex flex-col gap-2 border-b border-dashed border-[#3a3a3a] pb-4">
          {pair(`Getuige ${i + 1}: wie`, (t) => t.statements![i].role, (t, role) => ({ statements: at(t.statements!, i, { role }) }))}
          {pair("Verklaring", (t) => t.statements![i].text, (t, v) => ({ statements: at(t.statements!, i, { text: v }) }), 3)}
        </div>
      )))}

      {data.kind === "weekly" && section("Vragen", "Veertien vragen met een vast antwoord. Zes daarvan verschijnen pas na een eerdere vraag. De vraag zelf mag nog niets verklappen.", nlQuestions.map((q, i) => (
        <div key={i} className="flex flex-col gap-2 border-b border-dashed border-[#3a3a3a] pb-4">
          {pair(`${i + 1}. Vraag`, (t) => (t.questions as Question[])[i].text, (t, v) => ({ questions: at(t.questions as Question[], i, { text: v }) }))}
          {pair("Toelichting bij het antwoord", (t) => (t.questions as Question[])[i].reply, (t, reply) => ({ questions: at(t.questions as Question[], i, { reply }) }))}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-base font-bold">Antwoord
              <select value={q.answer} className={FIELD} onChange={(e) => both((t) => ({ questions: at(t.questions as Question[], i, { answer: e.target.value }) }))}>
                <option value="yes">Ja</option><option value="no">Nee</option><option value="irrelevant">N.v.t.</option>
              </select>
            </label>
            <Numbers label="Pas zichtbaar na vraag" value={unlocks[i] ?? []} max={nlQuestions.length} onChange={(from) => {
              const next = { ...unlocks };
              if (from.length > 0) next[i] = from.filter((x) => x !== i);
              else delete next[i];
              set({ unlocks: next });
            }} />
          </div>
        </div>
      )))}

      {data.kind !== "classic" && section("De verklaring", data.kind === "weekly"
        ? "Drie onderdelen. Bij elk hoort het bewijs: de vragen waarvan het antwoord dit onderdeel echt beslist. De juiste optie mag niet opvallen door lengte, toon of precisie."
        : "Drie vragen die de groep samen beantwoordt. De juiste optie mag niet opvallen door lengte, toon of precisie.",
        (text("nl")[theoryKey] as Theory[]).map((item, i) => (
          <div key={i} className="flex flex-col gap-2 border-b border-dashed border-[#3a3a3a] pb-4">
            {pair(`Onderdeel ${i + 1}`, (t) => (t[theoryKey] as Theory[])[i].prompt, (t, prompt) => ({ [theoryKey]: at(t[theoryKey] as Theory[], i, { prompt }) }))}
            {item.options.map((_, o) => (
              <div key={o} className="flex items-end gap-3">
                <input type="radio" name={`right-${i}`} checked={item.correct === o} aria-label={`Optie ${o + 1} is juist`} className="mb-3.5 h-5 w-5 shrink-0 accent-accent"
                  onChange={() => both((t) => ({ [theoryKey]: at(t[theoryKey] as Theory[], i, { correct: o }) }))} />
                <div className="min-w-0 flex-1">
                  {pair(item.correct === o ? `Optie ${o + 1}, juist` : `Optie ${o + 1}`, (t) => (t[theoryKey] as Theory[])[i].options[o],
                    (t, v) => ({ [theoryKey]: at(t[theoryKey] as Theory[], i, { options: (t[theoryKey] as Theory[])[i].options.map((x, n) => (n === o ? v : x)) }) }))}
                </div>
              </div>
            ))}
            {data.kind === "weekly" && <Numbers label="Bewijs: vraag" value={item.proof ?? []} max={nlQuestions.length} onChange={(proof) => both((t) => ({ theory: at(t.theory!, i, { proof }) }))} />}
          </div>
        )))}

      {section("Hints", "Twee of drie. Begin met een duwtje.", <>
        {text("nl").hints.map((_, i) => <div key={i}>{pair(`Hint ${i + 1}`, (t) => t.hints[i] ?? "", (t, v) => ({ hints: t.hints.map((h, n) => (n === i ? v : h)) }))}</div>)}
        <div className="flex gap-3">
          {text("nl").hints.length < 3 && <Button variant="secondary" onClick={() => both((t) => ({ hints: [...t.hints, ""] }))}>Derde hint</Button>}
          {text("nl").hints.length > 2 && <Button variant="ghost" onClick={() => both((t) => ({ hints: t.hints.slice(0, 2) }))}>Verwijder hint 3</Button>}
        </div>
      </>)}

      {section("Labels", null, <>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {select("Thema", "theme", THEMES.map((t) => [t, t]))}
          {select("Moeilijkheid", "difficulty", [["easy", "Makkelijk"], ["medium", "Gemiddeld"], ["hard", "Moeilijk"]])}
          {select("Sfeer", "mood", [["mild", "Luchtig"], ["dark", "Duister"], ["intense", "Heftig"]])}
          <label className="flex flex-col gap-1.5 text-base font-bold">Minuten<input type="number" min={3} max={60} value={Number(data.minutes)} onChange={(e) => set({ minutes: Number(e.target.value) })} className={FIELD} /></label>
        </div>
        <label className="flex min-h-11 items-center gap-2.5 text-base"><input type="checkbox" className="h-5 w-5 accent-accent" checked={Boolean(data.familyFriendly)} onChange={(e) => set({ familyFriendly: e.target.checked })} />Zonder aarzelen te vertellen aan een kind van acht</label>
        <fieldset>
          <legend className="text-base font-bold">Waar moet je voor waarschuwen?</legend>
          <div className="flex flex-wrap gap-x-5">
            {TAGS.map((tag) => <label key={tag} className="flex min-h-11 items-center gap-2 text-base"><input type="checkbox" className="h-5 w-5 accent-accent" checked={tags.includes(tag)} onChange={(e) => set({ tags: e.target.checked ? [...tags, tag] : tags.filter((x) => x !== tag) })} />{TAG[tag]}</label>)}
          </div>
        </fieldset>
        {data.kind === "classic" && isNew && <label className="flex min-h-11 items-center gap-2.5 text-base"><input type="checkbox" className="h-5 w-5 accent-accent" checked={Boolean(data.open)} onChange={(e) => set({ open: e.target.checked })} />Krijgt een eigen openbare pagina (Vertelkaart)</label>}
        <label className="flex max-w-md flex-col gap-1.5 text-base font-bold">Adres
          <input value={String(data.slug ?? "")} disabled={!isNew} onChange={(e) => set({ slug: e.target.value })} className={`${FIELD} disabled:opacity-60`} />
          {!isNew && <span className="text-sm font-medium text-text-secondary">Ligt vast, want mensen hebben links naar deze zaak.</span>}
        </label>
      </>)}
    </div>
  );
}

/** "3, 9": question numbers as people count them (from 1), stored from 0. */
function Numbers({ label, value, max, onChange }: { label: string; value: number[]; max: number; onChange: (value: number[]) => void }) {
  const shown = value.map((n) => n + 1).join(", ");
  const [typed, setTyped] = useState(shown);
  const parse = (raw: string) => [...new Set((raw.match(/\d+/g) ?? []).map((n) => Number(n) - 1).filter((n) => n >= 0 && n < max))];
  // Follows changes from outside (loading an old version) without fighting someone who's typing "3, ".
  const current = parse(typed).join() === value.join() ? typed : shown;
  return (
    <label className="flex flex-col gap-1.5 text-base font-bold">{label}
      <input inputMode="numeric" value={current} placeholder="bijvoorbeeld 3, 9" className={FIELD} onChange={(e) => { setTyped(e.target.value); onChange(parse(e.target.value)); }} />
    </label>
  );
}
