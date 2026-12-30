"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { PrivateCase } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { savePrivateCase } from "@/lib/supabase/cards";
import { getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/Button";
import { TellerView } from "./TellerView";

const FIELD = "w-full rounded-lg border-2 border-border bg-bg-primary px-3.5 py-3 text-base font-medium text-text-primary placeholder:text-text-secondary/70 focus:border-accent";
const MAX_FACTS = 4;
const MAX_HINTS = 3;

/**
 * Four questions anyone can answer: what's it called, what do people see, what
 * really happened, and how would you help them. Facts and hints are optional
 * and appear one at a time, so the form starts small.
 */
export function PrivateCaseForm({ existing, onSaved, onCancel }: { existing: PrivateCase | null; onSaved: () => void; onCancel?: () => void }) {
  const locale = useLocale();
  const t = useTranslations("Create");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [scenario, setScenario] = useState(existing?.scenario ?? "");
  const [solution, setSolution] = useState(existing?.solution ?? "");
  const [facts, setFacts] = useState<string[]>(existing && existing.core.length > 0 ? existing.core.map((f) => f.text) : [""]);
  const [hints, setHints] = useState<string[]>(existing && existing.hints.length > 0 ? existing.hints.map((h) => h.text) : [""]);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filled = (list: string[]) => list.map((x) => x.trim()).filter(Boolean);
  const complete = !!title.trim() && !!scenario.trim() && !!solution.trim();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!complete) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      await savePrivateCase(supabase, {
        id: existing?.id ?? null,
        locale: existing?.locale ?? locale,
        title, scenario, solution,
        facts: filled(facts),
        hints: filled(hints),
      });
      onSaved();
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
      setBusy(false);
    }
  }

  if (preview) {
    return (
      <TellerView
        title={title}
        scenario={scenario}
        sheet={{
          solution,
          core: filled(facts).map((text, position) => ({ position, text })),
          details: [],
          hints: filled(hints).map((text, position) => ({ position, text })),
        }}
        onLeave={() => setPreview(false)}
        afterReveal={<Button className="py-3.5 text-xl" onClick={() => setPreview(false)}>{t("backToForm")}</Button>}
      />
    );
  }

  const list = (kind: "fact" | "hint", values: string[], set: (v: string[]) => void, max: number) => (
    <fieldset className="flex flex-col gap-2.5">
      <legend className="text-lg font-bold">{t(`${kind}s`)}</legend>
      <p className="text-base text-text-secondary">{t(`${kind}sHelp`)}</p>
      {values.map((value, index) => (
        <input
          key={index}
          value={value}
          onChange={(e) => set(values.map((v, i) => (i === index ? e.target.value : v)))}
          maxLength={160}
          aria-label={t(`${kind}Number`, { number: index + 1 })}
          placeholder={t(`${kind}Placeholder`)}
          className={FIELD}
        />
      ))}
      {values.length < max && values[values.length - 1].trim() && (
        <Button type="button" variant="ghost" className="self-start" onClick={() => set([...values, ""])}>{t(`add_${kind}`)}</Button>
      )}
    </fieldset>
  );

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-7 rounded-[14px] border-2 border-border bg-bg-secondary p-5 sm:p-7">
      <label className="flex flex-col gap-2 text-lg font-bold">
        {t("title")}
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} required placeholder={t("titlePlaceholder")} className={FIELD} />
      </label>
      <label className="flex flex-col gap-2 text-lg font-bold">
        {t("scenario")}
        <span className="text-base font-medium text-text-secondary">{t("scenarioHelp")}</span>
        <textarea value={scenario} onChange={(e) => setScenario(e.target.value)} maxLength={1500} rows={4} required placeholder={t("scenarioPlaceholder")} className={FIELD} />
      </label>
      <label className="flex flex-col gap-2 text-lg font-bold">
        {t("solution")}
        <span className="text-base font-medium text-text-secondary">{t("solutionHelp")}</span>
        <textarea value={solution} onChange={(e) => setSolution(e.target.value)} maxLength={1500} rows={4} required placeholder={t("solutionPlaceholder")} className={FIELD} />
      </label>
      {list("fact", facts, setFacts, MAX_FACTS)}
      {list("hint", hints, setHints, MAX_HINTS)}
      <p className="text-base text-text-secondary">{t("privacy")}</p>
      {error && <p role="alert" className="text-sm font-bold text-danger">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" className="min-h-12 flex-[1_1_220px] text-xl" disabled={!complete || busy}>{busy ? t("saving") : existing ? t("save") : t("create")}</Button>
        <Button type="button" variant="secondary" className="min-h-12 flex-auto" disabled={!complete} onClick={() => setPreview(true)}>{t("preview")}</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>{t("cancel")}</Button>}
      </div>
    </form>
  );
}
