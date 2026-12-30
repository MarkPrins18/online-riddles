import { cache } from "react";
import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/publicClient";
import { getCaseCard, getWeeklyCase, listCaseCards, listWeeklyCases } from "@/lib/supabase/cards";

// Server-side reads for the public case pages: the same spoiler-free rows any
// visitor gets, without a session. Kept for ten minutes across visitors, so a
// link that gets passed around doesn't reach the database for every click;
// `cache()` on top lets generateMetadata and the page share one read.
const TEN_MINUTES = { revalidate: 600 };
const cards = unstable_cache((slug: string, locale: string) => getCaseCard(createPublicClient(), slug, locale), ["case-card"], TEN_MINUTES);
const list = unstable_cache((locale: string) => listCaseCards(createPublicClient(), locale, {}, 0, 60), ["case-cards"], TEN_MINUTES);
const weekly = unstable_cache((slug: string | null, locale: string) => getWeeklyCase(createPublicClient(), slug, locale), ["weekly-case"], TEN_MINUTES);
const weeklies = unstable_cache((locale: string) => listWeeklyCases(createPublicClient(), locale), ["weekly-cases"], TEN_MINUTES);

// A database hiccup shows the page's empty state instead of an error page,
// and isn't cached.
async function quietly<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    console.error("cases: read failed", error);
    return fallback;
  }
}
const isSlug = (slug: string) => /^[a-z0-9-]{1,80}$/.test(slug);

export const readCard = cache((slug: string, locale: string) => quietly(async () => (isSlug(slug) ? cards(slug, locale) : null), null));
export const readCards = cache((locale: string) => quietly(() => list(locale), []));
export const readWeekly = cache((slug: string | null, locale: string) => quietly(async () => (slug === null || isSlug(slug) ? weekly(slug, locale) : null), null));
export const readWeeklyList = cache((locale: string) => quietly(() => weeklies(locale), []));
