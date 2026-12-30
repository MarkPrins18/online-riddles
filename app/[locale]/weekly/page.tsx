import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata, shareImage } from "@/lib/cases/metadata";
import { readWeekly, readWeeklyList } from "@/lib/cases/queries";
import { PageShell } from "@/components/PageShell";
import { WeeklyArchive } from "@/components/weekly/WeeklyArchive";
import { WeeklyClient } from "@/components/weekly/WeeklyClient";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const [t, current] = await Promise.all([getTranslations({ locale, namespace: "Metadata" }), readWeekly(null, locale)]);
  return pageMetadata({
    locale,
    path: "/weekly",
    title: current ? t("weeklyTitle", { title: current.title }) : t("weeklyFallback"),
    description: t("weeklyDescription"),
    image: current ? shareImage("weekly", locale, current.slug) : undefined,
  });
}

export default async function WeeklyPage({ params }: Props) {
  const { locale } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  const t = await getTranslations("Weekly");
  const [current, list] = await Promise.all([readWeekly(null, locale), readWeeklyList(locale)]);
  return (
    <PageShell pathname="/weekly">
      {current ? (
        <>
          <WeeklyClient key={current.slug} initial={current} isLatest />
          <WeeklyArchive initial={list} currentSlug={current.slug} />
        </>
      ) : (
        <div className="mx-auto max-w-2xl py-10">
          <h1 className="font-display text-5xl uppercase">{t("title")}</h1>
          <p className="mt-3 text-lg">{t("none")}</p>
        </div>
      )}
    </PageShell>
  );
}
