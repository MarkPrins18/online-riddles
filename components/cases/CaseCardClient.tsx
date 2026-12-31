"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import type { CaseCard, MoodFilter, TellerSheet } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { nextCaseCard, openCaseCard } from "@/lib/supabase/cards";
import { rpcErrorCode } from "@/lib/supabase/rpc";
import { getSiteUrl, localizedPath } from "@/lib/siteUrl";
import { Button } from "@/components/ui/Button";
import { CaseLabels } from "@/components/CaseLabels";
import { ReportButton } from "@/components/ReportButton";
import { ShareButton } from "@/components/ShareButton";
import { StartRoomForm } from "./StartRoomForm";
import { TellerView } from "./TellerView";

/** Same heaviness as the case at hand, so "another one" never turns a mild evening dark. */
export function moodForNext(card: Pick<CaseCard, "familyFriendly" | "mood">): MoodFilter {
  if (card.familyFriendly) return "family";
  return card.mood === "mild" ? "mild" : card.mood === "intense" ? "all" : "dark";
}

/**
 * The public page of one case. The story is there for everyone, including
 * search engines. The solution is not on the page or in its source: it's
 * fetched only after someone deliberately becomes the storyteller.
 */
export function CaseCardClient({ card }: { card: CaseCard }) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("CaseCard");
  const [sheet, setSheet] = useState<TellerSheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(rpcErrorCode(err) === "RL001" ? t("tooMany") : t("error"));
    } finally {
      setBusy(false);
    }
  }

  const tell = () =>
    run(async () => {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const result = await openCaseCard(supabase, card.slug, locale);
      if (!result) throw new Error("gone");
      setSheet(result);
    });
  const another = () =>
    run(async () => {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const next = await nextCaseCard(supabase, moodForNext(card), card.slug);
      if (!next) throw new Error("none");
      router.push(`/cases/${next.slug}${next.isRepeat ? "?again=1" : ""}`);
    });

  const share = (
    <ShareButton
      text={t("shareText", { title: card.title, scenario: card.scenario })}
      url={`${getSiteUrl()}${localizedPath(locale, `/cases/${card.slug}`)}`}
      label={t("share")}
      moment="card_shared"
      className="w-full"
    />
  );

  if (sheet) {
    return (
      <TellerView
        title={card.title}
        scenario={card.scenario}
        sheet={sheet}
        onLeave={() => setSheet(null)}
        afterReveal={
          <>
            <Button className="py-3.5 text-xl" onClick={another} disabled={busy}>{busy ? t("busy") : t("another")}</Button>
            {share}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            <div className="text-center"><ReportButton item={{ kind: "case", target: card.slug }} /></div>
          </>
        }
      />
    );
  }

  return (
    <article className="mx-auto w-full max-w-2xl pt-4">
      <CaseLabels card={card} />
      <h1 className="mt-3 font-display text-5xl uppercase leading-[0.98] sm:text-7xl">{card.title}</h1>
      <p className="mt-6 text-xl font-medium leading-[1.6] sm:text-2xl">{card.scenario}</p>

      <section className="mt-8 rounded-[14px] border-2 border-border bg-bg-secondary p-5 sm:p-7">
        <h2 className="font-display text-2xl uppercase">{t("whatHappened")}</h2>
        <p className="mt-2 text-base leading-relaxed text-text-primary/90">{t("howTo")}</p>
        <div className="mt-5 flex flex-col gap-3">
          <Button className="min-h-14 text-xl" onClick={tell} disabled={busy}>{busy ? t("busy") : t("tell")}</Button>
          <p className="text-center text-sm text-text-secondary">{t("tellHint")}</p>
          {share}
          <Button variant="ghost" onClick={another} disabled={busy}>{t("other")}</Button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </section>

      <section className="mt-5 rounded-[14px] border-2 border-border p-5 sm:p-7">
        <h2 className="font-display text-2xl uppercase">{t("online")}</h2>
        <p className="mb-4 mt-2 text-base leading-relaxed text-text-primary/90">{t("onlineBody")}</p>
        <StartRoomForm source={{ slug: card.slug }} />
      </section>
    </article>
  );
}
