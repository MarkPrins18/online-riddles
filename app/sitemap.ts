import type { MetadataRoute } from "next";
import { listCaseCards, listWeeklyCases } from "@/lib/supabase/cards";
import { createPublicClient } from "@/lib/supabase/publicClient";
import { getSiteUrl } from "@/lib/siteUrl";

// Rebuilt every hour: a new weekly case or community pack shouldn't have to
// wait for the next deploy to be found.
export const revalidate = 3600;

const siteUrl = getSiteUrl();

// Well under Google's 50,000-URL-per-sitemap limit — a single sitemap.ts
// (no sharding via generateSitemaps) is enough for that. If the published
// community pack count ever approaches this, split by generateSitemaps
// (see the Next.js docs) — but that also needs robots.ts's `sitemap` field
// to enumerate the resulting /sitemap/<n>.xml files instead of one static
// path, so don't add the sharding half without the other.
const MAX_PACK_URLS = 20000;

type LocalizedEntry = Omit<MetadataRoute.Sitemap[number], "url" | "alternates">;

// Every indexable page lives under app/[locale] (see i18n/routing.ts):
// English is unprefixed ("as-needed"), Dutch gets an explicit /nl prefix.
// One `path` (e.g. "/community/<id>") is therefore always two URLs here,
// each pointing at the other via `alternates.languages` — the sitemap's
// own hreflang signal, on top of the `Link` response header next-intl's
// middleware already adds to every response (alternateLinks: true).
function localizedUrls(path: string, entry: LocalizedEntry = {}): MetadataRoute.Sitemap {
  const enUrl = `${siteUrl}${path}`;
  const nlUrl = `${siteUrl}/nl${path}`;
  const alternates = { languages: { en: enUrl, nl: nlUrl } };
  return [
    { url: enUrl, alternates, ...entry },
    { url: nlUrl, alternates, ...entry },
  ];
}

const STATIC_ROUTES: MetadataRoute.Sitemap = [
  ...localizedUrls("", { changeFrequency: "weekly", priority: 1 }),
  ...localizedUrls("/cases", { changeFrequency: "weekly", priority: 0.9 }),
  ...localizedUrls("/weekly", { changeFrequency: "weekly", priority: 0.9 }),
  ...localizedUrls("/create", { changeFrequency: "monthly", priority: 0.6 }),
  ...localizedUrls("/community", { changeFrequency: "daily", priority: 0.4 }),
  ...localizedUrls("/privacy", { changeFrequency: "yearly", priority: 0.3 }),
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // A transient Supabase error shouldn't take down the whole sitemap (or,
  // since this route prerenders at build time, the whole build) — degrade
  // to the static routes instead of failing the request.
  let packUrls: MetadataRoute.Sitemap = [];
  try {
    const supabase = createPublicClient();
    // Published community packs only — same set list_community_packs_newest
    // (schema.sql) surfaces on /community, so this never links a page a
    // visitor can't actually reach from there. Room pages are private/
    // session-bound (see robots.ts), and "my packs"/profile are per-player.
    const { data: packs, error } = await supabase
      .from("story_packs")
      .select("id, created_at")
      .eq("is_community", true)
      .eq("is_published", true)
      .order("created_at", { ascending: true })
      .range(0, MAX_PACK_URLS - 1);
    if (error) throw error;

    packUrls = (packs ?? []).flatMap((pack) =>
      localizedUrls(`/community/${pack.id}`, {
        lastModified: pack.created_at,
        changeFrequency: "monthly",
        priority: 0.5,
      })
    );
  } catch (error) {
    console.error("sitemap: failed to load community packs", error);
  }

  let caseUrls: MetadataRoute.Sitemap = [];
  try {
    const supabase = createPublicClient();
    const [weekly, ...pages] = await Promise.all([
      listWeeklyCases(supabase, "nl"),
      ...Array.from({ length: 10 }, (_, page) => listCaseCards(supabase, "nl", {}, page * 60, 60)),
    ]);
    caseUrls = [
      ...pages.flat().flatMap((card) => localizedUrls(`/cases/${card.slug}`, { changeFrequency: "monthly", priority: 0.7 })),
      ...weekly.flatMap((card) =>
        localizedUrls(`/weekly/${card.slug}`, { lastModified: card.publishedAt ?? undefined, changeFrequency: "yearly", priority: 0.6 })
      ),
    ];
  } catch (error) {
    console.error("sitemap: failed to load cases", error);
  }

  return [...STATIC_ROUTES, ...caseUrls, ...packUrls];
}
