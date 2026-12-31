"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { CaseCard } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { listCaseCards } from "@/lib/supabase/cards";
import { CaseLabels } from "@/components/CaseLabels";
import { Button } from "@/components/ui/Button";
import { TableStartButton } from "./TableStartButton";

type Filter = "all" | "family" | "mild" | "dark" | "intense";
const FILTERS: Filter[] = ["all", "family", "mild", "dark", "intense"];
const PAGE = 60;

/**
 * Every public case, story only. One row of choices, not a filter panel: who's
 * at the table is what decides. Cases this device already told move to the
 * back with a note, so browsing keeps offering something new.
 */
export function CaseGrid({ initial }: { initial: CaseCard[] }) {
  const locale = useLocale();
  const t = useTranslations("Cases");
  const tLabels = useTranslations("CaseLabels");
  const [cards, setCards] = useState(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [hasMore, setHasMore] = useState(initial.length === PAGE);
  const [isLoading, setIsLoading] = useState(false);

  // The server renders the list without knowing who's looking; ask again with
  // this browser's session, if it has one, for what was already told.
  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session && initial.length > 0) return;
      const fresh = await listCaseCards(supabase, locale, {}, 0, PAGE).catch(() => null);
      if (!cancelled && fresh) setCards((current) => [...fresh, ...current.slice(PAGE)]);
    });
    return () => {
      cancelled = true;
    };
  }, [initial, locale]);

  async function loadMore() {
    setIsLoading(true);
    const more = await listCaseCards(createClient(), locale, {}, cards.length, PAGE).catch(() => []);
    setCards((current) => [...current, ...more.filter((m) => !current.some((c) => c.slug === m.slug))]);
    setHasMore(more.length === PAGE);
    setIsLoading(false);
  }

  const shown = useMemo(
    () =>
      cards
        .filter((c) => filter === "all" || (filter === "family" ? c.familyFriendly : c.mood === filter))
        .sort((a, b) => Number(!!a.seen) - Number(!!b.seen)),
    [cards, filter]
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("filterLabel")}>
        {FILTERS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            onClick={() => setFilter(option)}
            className={`min-h-11 cursor-pointer rounded-full border-2 px-4 text-base font-bold ${
              filter === option ? "border-accent text-accent" : "border-border text-text-secondary hover:border-text-secondary"
            }`}
          >
            {option === "all" ? t("all") : option === "family" ? tLabels("family") : tLabels(`mood_${option}`)}
          </button>
        ))}
        <TableStartButton mood={filter === "intense" ? "all" : filter === "all" ? "dark" : filter} className="sm:ml-auto" />
      </div>

      {shown.length === 0 ? (
        <p className="mt-8 text-lg">{t("empty")}</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((card) => (
            <li key={card.slug} className="flex">
              <Link href={`/cases/${card.slug}`} className="pinned-hover flex w-full flex-col rounded-[10px] border-2 border-border bg-bg-secondary p-5 hover:border-accent">
                <h2 className="font-display text-2xl uppercase leading-[1.02]">{card.title}</h2>
                <p className="mb-4 mt-2.5 line-clamp-4 text-base leading-snug text-text-primary/90">{card.scenario}</p>
                <div className="mt-auto">
                  <CaseLabels card={card} />
                  {card.seen && <p className="mt-1 text-sm font-bold">{t("seen")}</p>}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {hasMore && <Button variant="secondary" className="mx-auto mt-8 flex" onClick={loadMore} disabled={isLoading}>{isLoading ? t("loading") : t("more")}</Button>}
    </>
  );
}
