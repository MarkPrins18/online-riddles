import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata } from "@/lib/cases/metadata";
import { CreateClient } from "@/components/cases/CreateClient";
import { PageShell } from "@/components/PageShell";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Metadata" });
  return pageMetadata({ locale, path: "/create", title: t("createTitle"), description: t("createDescription") });
}

export default async function CreatePage({ params }: Props) {
  const { locale } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  const t = await getTranslations("Create");
  return (
    <PageShell pathname="/create">
      <div className="mx-auto mb-8 mt-4 max-w-2xl">
        <h1 className="font-display text-6xl uppercase leading-none sm:text-7xl">{t("heading")}</h1>
        <p className="mt-3 text-lg text-text-primary/90">{t("lead")}</p>
      </div>
      <CreateClient />
    </PageShell>
  );
}
