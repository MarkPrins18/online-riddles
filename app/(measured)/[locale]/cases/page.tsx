import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata } from "@/lib/cases/metadata";
import { readCards } from "@/lib/cases/queries";
import { CaseGrid } from "@/components/cases/CaseGrid";
import { PageShell } from "@/components/PageShell";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return pageMetadata({ locale, path: "/cases", title: t("casesTitle"), description: t("casesDescription") });
}

export default async function CasesPage({ params }: Props) {
  const { locale } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  const t = await getTranslations("Cases");
  const cards = await readCards(locale);
  return (
    <PageShell pathname="/cases">
      <h1 className="mt-4 font-display text-6xl uppercase leading-none sm:text-7xl">{t("title")}</h1>
      <p className="mb-6 mt-3 max-w-[38em] text-lg text-text-primary/90">{t("lead")}</p>
      <CaseGrid initial={cards} />
    </PageShell>
  );
}
