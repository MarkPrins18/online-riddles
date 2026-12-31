"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { TellerSheet } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { getPrivateCase, openPrivateCase, type PrivateCaseView } from "@/lib/supabase/cards";
import { Button } from "@/components/ui/Button";
import { ReportButton } from "@/components/ReportButton";
import { StartRoomForm } from "./StartRoomForm";
import { TellerView } from "./TellerView";

/**
 * Someone's own case, opened through its secret link. Loaded in the browser
 * on purpose: nothing of it ends up in the page source, a cache or a link
 * preview.
 */
export function PrivateCaseClient({ token }: { token: string }) {
  const t = useTranslations("PrivateCase");
  const [view, setView] = useState<PrivateCaseView | null | undefined>(undefined);
  const [sheet, setSheet] = useState<TellerSheet | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const result = await getPrivateCase(supabase, token);
      if (!cancelled) setView(result);
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function tell() {
    setFailed(false);
    try {
      const result = await openPrivateCase(createClient(), token);
      if (!result) throw new Error("gone");
      setSheet(result);
    } catch {
      setFailed(true);
    }
  }

  if (view === undefined && !failed) return <p role="status" className="py-10 text-center text-base text-text-secondary">{t("loading")}</p>;
  if (!view) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <h1 className="font-display text-5xl uppercase">{failed ? t("failedTitle") : t("goneTitle")}</h1>
        <p className="mt-3 text-lg">{failed ? t("failedBody") : t("goneBody")}</p>
        <Link href="/cases" className="mt-5 inline-block text-base font-bold underline underline-offset-4 hover:text-accent">{t("toCases")}</Link>
      </div>
    );
  }

  if (sheet) {
    return (
      <TellerView
        title={view.title}
        scenario={view.scenario}
        sheet={sheet}
        onLeave={() => setSheet(null)}
        afterReveal={
          <>
            <Link href="/create" className="rounded-lg border-2 border-accent bg-accent px-4 py-3.5 text-center font-display text-xl uppercase tracking-wide text-ink hover:bg-accent-muted">{t("makeOne")}</Link>
            <Link href="/cases" className="min-h-11 content-center text-center text-base font-bold underline underline-offset-4 hover:text-accent">{t("toCases")}</Link>
            {!view.isOwner && <div className="text-center"><ReportButton item={{ kind: "case", target: token }} /></div>}
          </>
        }
      />
    );
  }

  return (
    <article className="mx-auto w-full max-w-2xl pt-4">
      <p className="text-base font-extrabold text-text-secondary">{t("label")}</p>
      <h1 className="mt-2 font-display text-5xl uppercase leading-[0.98] sm:text-7xl">{view.title}</h1>
      <p className="mt-6 whitespace-pre-line text-xl font-medium leading-[1.6] sm:text-2xl">{view.scenario}</p>
      {view.suspended && <p className="mt-5 text-base font-bold text-danger">{t("suspended")}</p>}
      <section className="mt-8 rounded-[14px] border-2 border-border bg-bg-secondary p-5 sm:p-7">
        <p className="text-base leading-relaxed">{view.isOwner ? t("ownerHelp") : t("guestHelp")}</p>
        <Button className="mt-4 min-h-14 w-full text-xl" onClick={tell}>{t("tell")}</Button>
        <p className="mt-2 text-center text-sm text-text-secondary">{t("tellHint")}</p>
        {failed && <p role="alert" className="mt-2 text-sm text-danger">{t("failedBody")}</p>}
      </section>
      <section className="mt-5 rounded-[14px] border-2 border-border p-5 sm:p-7">
        <h2 className="font-display text-2xl uppercase">{t("online")}</h2>
        <p className="mb-4 mt-2 text-base text-text-primary/90">{t("onlineBody")}</p>
        <StartRoomForm source={{ token }} />
      </section>
      {!view.isOwner && <div className="mt-4 text-center"><ReportButton item={{ kind: "case", target: token }} /></div>}
    </article>
  );
}
