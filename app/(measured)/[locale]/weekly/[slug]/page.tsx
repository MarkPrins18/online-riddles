import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata, shareImage } from "@/lib/cases/metadata";
import { readWeekly, readWeeklyList } from "@/lib/cases/queries";
import { PageShell } from "@/components/PageShell";
import { WeeklyArchive } from "@/components/weekly/WeeklyArchive";
import { WeeklyClient } from "@/components/weekly/WeeklyClient";

// The root layout reads the language cookie, so a page can't be prerendered on
// its first visit; without saying so, Next tries to and fails with a 500.
// The data behind it is cached (lib/cases/queries).
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const [t, item] = await Promise.all([getTranslations({ locale, namespace: "Metadata" }), readWeekly(slug, locale)]);
  if (!item) return { title: t("caseGone"), robots: { index: false } };
  return pageMetadata({
    locale,
    path: `/weekly/${slug}`,
    title: t("weeklyTitle", { title: item.title }),
    description: t("caseDescription", { scenario: item.scenario }),
    image: shareImage("weekly", locale, slug),
  });
}

export default async function WeeklyCasePage({ params }: Props) {
  const { locale, slug } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  const [item, list] = await Promise.all([readWeekly(slug, locale), readWeeklyList(locale)]);
  if (!item) notFound();
  return (
    <PageShell pathname={`/weekly/${slug}`}>
      <WeeklyClient key={slug} initial={item} isLatest={list[0]?.slug === slug} />
      <WeeklyArchive initial={list} currentSlug={slug} />
    </PageShell>
  );
}
