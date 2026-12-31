"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { WeeklyListItem } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { listWeeklyCases } from "@/lib/supabase/cards";

/** Every earlier weekly case stays playable, for whoever missed it. */
export function WeeklyArchive({ initial, currentSlug }: { initial: WeeklyListItem[]; currentSlug: string }) {
  const locale = useLocale();
  const t = useTranslations("Weekly");
  const [items, setItems] = useState(initial);

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      const mine = await listWeeklyCases(supabase, locale).catch(() => null);
      if (!cancelled && mine) setItems(mine);
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const earlier = items.filter((item) => item.slug !== currentSlug);
  if (earlier.length === 0) return null;
  return (
    <section id="archive" className="mx-auto mt-14 w-full max-w-2xl scroll-mt-6">
      <h2 className="font-display text-3xl uppercase">{t("archive")}</h2>
      <ul className="mt-3 divide-y divide-dashed divide-[#3a3a3a]">
        {earlier.map((item) => (
          <li key={item.slug}>
            <Link href={`/weekly/${item.slug}`} className="flex min-h-14 items-center justify-between gap-4 py-3 hover:text-accent">
              <span className="text-lg font-bold leading-snug"><span className="font-display font-normal text-[#a39b8b]">{item.number} </span>{item.title}</span>
              {item.finished && <span className="shrink-0 text-sm font-bold text-text-secondary">{item.solved ? t("solvedStamp") : t("played")}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
