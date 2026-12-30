"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { PrivateCase } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { getAccountStatus } from "@/lib/supabase/accountAuth";
import { deletePrivateCase, listMyPrivateCases, setPrivateLink } from "@/lib/supabase/cards";
import { getSiteUrl, localizedPath } from "@/lib/siteUrl";
import { AccountModal } from "@/components/account/AccountModal";
import { Button } from "@/components/ui/Button";
import { ShareButton } from "@/components/ShareButton";
import { PrivateCaseForm } from "./PrivateCaseForm";

/** Make a case about your own people, and manage the ones you made: share, edit, switch the link off, delete. */
export function CreateClient() {
  const locale = useLocale();
  const t = useTranslations("Create");
  const [cases, setCases] = useState<PrivateCase[]>([]);
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [editing, setEditing] = useState<PrivateCase | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);
  const [error, setError] = useState(false);

  async function reload() {
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    if (!data.session) return;
    const [list, status] = await Promise.all([listMyPrivateCases(supabase), getAccountStatus(supabase)]);
    setCases(list);
    setIsAnonymous(!status || status.isAnonymous);
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the awaits inside reload()
    reload().catch(() => setError(true));
  }, []);

  async function run(action: () => Promise<unknown>) {
    setError(false);
    try {
      await action();
      await reload();
    } catch {
      setError(true);
    }
  }

  async function handleSaved() {
    setEditing(null);
    setJustSaved(true);
    setFormKey((k) => k + 1);
    await reload();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const linkOf = (item: PrivateCase) => `${getSiteUrl()}${localizedPath(locale, `/private/${item.token}`)}`;

  return (
    <div className="mx-auto w-full max-w-2xl">
      {justSaved && <p role="status" className="mb-5 border-l-4 border-accent pl-3 text-lg font-bold">{t("saved")}</p>}

      {cases.length > 0 && !editing && (
        <section className="mb-10">
          <h2 className="font-display text-3xl uppercase">{t("yours")}</h2>
          {isAnonymous && (
            <p className="mt-2 text-base text-text-secondary">
              {t("anonymous")}{" "}
              <button type="button" className="cursor-pointer font-bold underline underline-offset-4 hover:text-accent" onClick={() => setAccountOpen(true)}>{t("linkAccount")}</button>
            </p>
          )}
          <ul className="mt-4 flex flex-col gap-4">
            {cases.map((item) => (
              <li key={item.id} className="rounded-[10px] border-2 border-border bg-bg-secondary p-5">
                <h3 className="font-display text-2xl uppercase leading-tight">{item.title}</h3>
                <p className="mt-1.5 line-clamp-2 text-base text-text-primary/90">{item.scenario}</p>
                {item.suspended && <p className="mt-2 text-base font-bold text-danger">{t("suspended")}</p>}
                {item.token ? (
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    <ShareButton variant="primary" text={t("shareText", { title: item.title })} url={linkOf(item)} label={t("share")} moment="card_shared" />
                    <Link href={`/private/${item.token}`} className="inline-flex min-h-11 items-center rounded-lg border-2 border-text-primary px-4 font-display uppercase tracking-wide hover:bg-text-primary hover:text-ink">{t("play")}</Link>
                  </div>
                ) : (
                  <p className="mt-3 text-base font-bold text-text-secondary">{t("linkOff")}</p>
                )}
                <div className="mt-2 flex flex-wrap gap-x-2">
                  <Button variant="ghost" onClick={() => { setJustSaved(false); setEditing(item); }}>{t("edit")}</Button>
                  <Button variant="ghost" onClick={() => run(() => setPrivateLink(createClient(), item.id, !item.token))}>{item.token ? t("turnOff") : t("turnOn")}</Button>
                  <Button variant="ghost" onClick={() => window.confirm(t("deleteConfirm", { title: item.title })) && run(() => deletePrivateCase(createClient(), item.id))}>{t("delete")}</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert" className="mb-4 text-sm font-bold text-danger">{t("error")}</p>}

      <h2 className="mb-4 font-display text-3xl uppercase">{editing ? t("editHeading") : t("newHeading")}</h2>
      <PrivateCaseForm key={editing?.id ?? `new-${formKey}`} existing={editing} onSaved={handleSaved} onCancel={editing ? () => setEditing(null) : undefined} />
      {accountOpen && <AccountModal onClose={() => { setAccountOpen(false); reload().catch(() => undefined); }} />}
    </div>
  );
}
