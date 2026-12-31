import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata, shareImage } from "@/lib/cases/metadata";
import { PrivateCaseClient } from "@/components/cases/PrivateCaseClient";
import { PageShell } from "@/components/PageShell";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ locale: string; token: string }> };

// The same words for every private case, and out of search engines. The token
// stays out of the preview image's address too: chat apps fetch and keep that.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Metadata" });
  const meta = pageMetadata({
    locale,
    path: "/private",
    title: t("privateTitle"),
    description: t("privateDescription"),
    image: shareImage("private", locale, "zaak"),
    index: false,
  });
  return { ...meta, alternates: undefined, referrer: "no-referrer" };
}

export default async function PrivateCasePage({ params }: Props) {
  const { locale, token } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  return (
    <PageShell pathname={`/private/${token}`}>
      <PrivateCaseClient token={token} />
    </PageShell>
  );
}
