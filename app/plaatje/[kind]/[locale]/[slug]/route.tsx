import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { readCard, readWeekly } from "@/lib/cases/queries";
import { getSiteHost } from "@/lib/siteUrl";

/**
 * The picture under a shared link: the title and the opening of the story on
 * the site's own black, cream and yellow. A route of its own rather than an
 * opengraph-image file, because those would sit behind the language redirect
 * and some chat apps don't follow redirects for images.
 */
const fonts = Promise.all([
  readFile(path.join(process.cwd(), "assets/anton.woff")),
  readFile(path.join(process.cwd(), "assets/figtree-bold.woff")),
]);

const TEXT = {
  nl: { case: "Kraak jij deze zaak?", weekly: "Zaak van de Week", private: "Iemand heeft een zaak voor jullie", privateTitle: "Wat is er gebeurd?", rule: "Vraag alleen ja of nee" },
  en: { case: "Can you crack this case?", weekly: "Case of the Week", private: "Someone has a case for you", privateTitle: "What happened?", rule: "Ask only yes or no" },
};

export async function GET(_request: Request, { params }: { params: Promise<{ kind: string; locale: string; slug: string }> }) {
  const { kind, locale: rawLocale, slug } = await params;
  const locale = rawLocale === "nl" ? "nl" : "en";
  const text = TEXT[locale];
  // A private case never shows anything of its story in a preview: links get
  // unfurled in places the maker didn't think of.
  const card = kind === "case" ? await readCard(slug, locale) : kind === "weekly" ? await readWeekly(slug, locale) : null;
  const title = (card?.title ?? text.privateTitle).toUpperCase();
  const story = card?.scenario ?? "";
  const label = kind === "weekly" ? text.weekly : kind === "case" ? text.case : text.private;
  const [anton, figtree] = await fonts;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#111111", padding: 64, color: "#f3e9d2", fontFamily: "Figtree" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 34 }}>
          <div style={{ display: "flex", fontFamily: "Anton", fontSize: 46 }}>
            DETECTIVE<span style={{ color: "#f6c326" }}>NIGHTS</span>
          </div>
          <div style={{ display: "flex", color: "#b9b2a2" }}>{label}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontFamily: "Anton", fontSize: title.length > 26 ? 84 : 108, lineHeight: 1.04 }}>{title}</div>
          {story && (
            <div style={{ display: "flex", marginTop: 26, fontSize: 34, lineHeight: 1.4 }}>
              {story.length > 190 ? `${story.slice(0, story.lastIndexOf(" ", 187))}…` : story}
            </div>
          )}
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", background: "#f6c326", color: "#111111", fontFamily: "Anton", fontSize: 36, padding: "10px 24px" }}>{text.rule.toUpperCase()}</div>
          <div style={{ display: "flex", fontSize: 30, color: "#b9b2a2" }}>{getSiteHost()}</div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: "Anton", data: anton, weight: 400 },
        { name: "Figtree", data: figtree, weight: 700 },
      ],
      headers: { "Cache-Control": card || kind === "private" ? "public, max-age=3600, s-maxage=86400" : "public, max-age=60" },
    }
  );
}
