import type { Metadata } from "next";
import { localizedPath } from "@/lib/siteUrl";

/** Metadata every public page needs: its own address, both languages, and a preview that works in a chat app. */
export function pageMetadata({
  locale,
  path,
  title,
  description,
  image,
  index = true,
}: {
  locale: string;
  path: string;
  title: string;
  description: string;
  image?: string;
  index?: boolean;
}): Metadata {
  const url = localizedPath(locale, path);
  const images = image ? [{ url: image, width: 1200, height: 630, alt: title }] : undefined;
  return {
    title,
    description,
    alternates: { canonical: url, languages: { en: localizedPath("en", path), nl: localizedPath("nl", path) } },
    ...(index ? {} : { robots: { index: false, follow: false } }),
    openGraph: { title, description, url, type: "website", siteName: "DetectiveNights", locale: locale === "nl" ? "nl_NL" : "en_US", ...(images && { images }) },
    twitter: { card: "summary_large_image", title, description, ...(images && { images }) },
  };
}

/** Address of the generated share image (app/plaatje). */
export function shareImage(kind: "case" | "weekly" | "private", locale: string, slug: string): string {
  return `/plaatje/${kind}/${locale}/${slug}`;
}
