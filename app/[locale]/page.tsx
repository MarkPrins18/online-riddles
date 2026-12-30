import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { isLocale } from "@/lib/i18n/locales";
import { pageMetadata } from "@/lib/cases/metadata";
import { readCards, readWeekly } from "@/lib/cases/queries";
import { CreateRoomForm } from "@/components/lobby/CreateRoomForm";
import { DemoCase } from "@/components/home/DemoCase";
import { ReturnToRoom } from "@/components/home/ReturnToRoom";
import { TableStartButton } from "@/components/cases/TableStartButton";
import { CaseLabels } from "@/components/CaseLabels";
import { PageShell } from "@/components/PageShell";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "Metadata" });
  const meta = pageMetadata({ locale, path: "/", title: t("homeTitle"), description: t("homeDescription"), image: "/opengraph-image" });
  return { ...meta, title: { absolute: t("homeTitle") } };
}

// Three that show the range (funny, clever, moving); if one is ever retired
// the next public case takes its place.
const FEATURED = ["ze-komt-eraan", "slechtste-portret-van-het-rijk", "boodschappen-op-vrijdag"];

const TILE = "flex flex-col rounded-[14px] border-2 border-border bg-bg-secondary p-6";
const TILE_LINK = "mt-auto inline-flex min-h-12 items-center justify-center rounded-lg border-2 border-text-primary px-4 font-display text-lg uppercase tracking-wide hover:bg-text-primary hover:text-ink";

/**
 * One headline, one thing to do, and a case to try on the spot. Below that the
 * three other ways in: one phone at the table, alone this week, or a case
 * about your own friends.
 */
export default async function Home({ params }: Props) {
  const { locale } = await params;
  if (isLocale(locale)) setRequestLocale(locale);
  const [t, weekly, cards] = await Promise.all([getTranslations("HomePage"), readWeekly(null, locale), readCards(locale)]);

  const featured = [...cards].sort((a, b) => Number(FEATURED.includes(b.slug)) - Number(FEATURED.includes(a.slug))).slice(0, 3);

  return (
    <PageShell pathname="/">
      <ReturnToRoom />
      <section className="grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:items-start lg:gap-12">
        <div className="flex flex-col gap-5 lg:pt-6">
          <h1 className="whitespace-pre-line font-display text-[64px] uppercase leading-[0.92] tracking-[0.005em] sm:text-[104px]">{t("heading")}</h1>
          <p className="max-w-[27em] text-xl font-medium leading-normal text-text-primary/90">{t("lead")}</p>
          <CreateRoomForm />
          <div className="flex max-w-[516px] flex-wrap items-center justify-between gap-3 rounded-[14px] border-2 border-border p-5">
            <p className="min-w-0 flex-[1_1_200px] text-base font-medium leading-snug">
              <span className="block font-extrabold">{t("tableTitle")}</span>
              {t("tableBody")}
            </p>
            <TableStartButton label={t("tableButton")} />
          </div>
          <p className="text-base font-medium text-text-secondary">{t("facts")}</p>
        </div>
        <DemoCase />
      </section>

      <section className="mt-12 grid gap-5 md:grid-cols-2">
        {weekly && (
          <div className={TILE}>
            <p className="text-sm font-extrabold text-text-secondary">{t("weeklyLabel")}</p>
            <h2 className="mt-1 font-display text-4xl uppercase leading-none">{weekly.title}</h2>
            <p className="mb-5 mt-3 text-base leading-relaxed text-text-primary/90">{weekly.scenario}</p>
            <Link href="/weekly" className={TILE_LINK}>{t("weeklyButton")}</Link>
          </div>
        )}
        <div className={TILE}>
          <p className="text-sm font-extrabold text-text-secondary">{t("makeLabel")}</p>
          <h2 className="mt-1 font-display text-4xl uppercase leading-none">{t("makeTitle")}</h2>
          <p className="mb-5 mt-3 text-base leading-relaxed text-text-primary/90">{t("makeBody")}</p>
          <Link href="/create" className={TILE_LINK}>{t("makeButton")}</Link>
        </div>
      </section>

      {featured.length > 0 && (
        <section className="mt-12">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="font-display text-4xl uppercase">{t("casesTitle")}</h2>
            <Link href="/cases" className="min-h-11 content-center text-base font-bold underline underline-offset-4 hover:text-accent">{t("casesAll")}</Link>
          </div>
          <ul className="mt-4 grid gap-4 md:grid-cols-3">
            {featured.map((card) => (
              <li key={card.slug} className="flex">
                <Link href={`/cases/${card.slug}`} className="pinned-hover flex w-full flex-col rounded-[10px] border-2 border-border bg-bg-secondary p-5 hover:border-accent">
                  <h3 className="font-display text-2xl uppercase leading-[1.02]">{card.title}</h3>
                  <p className="mb-4 mt-2.5 text-base leading-snug text-text-primary/90">{card.scenario}</p>
                  <div className="mt-auto"><CaseLabels card={card} /></div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PageShell>
  );
}
