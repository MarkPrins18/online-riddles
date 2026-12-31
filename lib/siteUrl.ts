const PRODUCTION_URL = "https://detectivenights.com";

/**
 * The public address of the site, without a trailing slash. Everything that
 * leaves the site uses this: canonical links, the sitemap, share previews,
 * the address on the recap image.
 *
 * Falls back to the real domain in any production build. It used to fall back
 * to localhost, and because the variable was never set on the live site,
 * Google and every shared link were given http://localhost:3000.
 */
export function getSiteUrl(): string {
  const configured = (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "");
  const isLocal = /^https?:\/\/(localhost|127\.)/.test(configured);
  if (configured && !(isLocal && process.env.VERCEL_ENV === "production")) return configured;
  return process.env.NODE_ENV === "production" ? PRODUCTION_URL : "http://localhost:3000";
}

/** Shown to people: "detectivenights.com". */
export function getSiteHost(): string {
  return new URL(getSiteUrl()).host;
}

/** Path of a page under app/[locale] in the given language. English has no prefix. */
export function localizedPath(locale: string, path: string): string {
  const clean = path === "/" ? "" : path;
  return locale === "nl" ? `/nl${clean}` : clean || "/";
}
