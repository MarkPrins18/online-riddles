import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata, shareImage } from "@/lib/cases/metadata";
import { readCard } from "@/lib/cases/queries";
import { getSiteUrl, localizedPath } from "@/lib/siteUrl";
import { CaseCardClient } from "@/components/cases/CaseCardClient";
import { RepeatNotice } from "@/components/cases/RepeatNotice";
import { PageShell } from "@/components/PageShell";

// The root layout reads the language cookie, so a page can't be prerendered on
// its first visit; without saying so, Next tries to and fails with a 500.
// The data behind it is cached (lib/cases/queries).
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string; slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, slug } = await params;
  const [t, card] = await Promise.all([getTranslations({ locale, namespace: "Metadata" }), readCard(slug, locale)]);
  if (!card) return { title: t("caseGone"), robots: { index: false } };
  return pageMetadata({
    locale,
    path: `/cases/${slug}`,
    title: card.title,
    description: t("caseDescription", { scenario: card.scenario }),
    image: shareImage("case", locale, slug),
  });
}

export default async function CasePage({ params }: Props) {
  const { locale, slug } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  const card = await readCard(slug, locale);
  if (!card) notFound();

  // Structured data describes the riddle, never its answer.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    name: card.title,
    abstract: card.scenario,
    genre: card.theme,
    inLanguage: card.locale,
    isFamilyFriendly: card.familyFriendly,
    url: `${getSiteUrl()}${localizedPath(locale, `/cases/${slug}`)}`,
    isPartOf: { "@type": "WebSite", name: "DetectiveNights", url: getSiteUrl() },
  };
  return (
    <PageShell pathname={`/cases/${slug}`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
      <RepeatNotice />
      <CaseCardClient key={slug} card={card} />
    </PageShell>
  );
}
