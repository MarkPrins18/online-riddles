"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { deleteMyAccount } from "@/lib/supabase/accountAuth";
import { rpcErrorCode } from "@/lib/supabase/rpc";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";

/**
 * Deleting everything, without having to ask anyone. An account has to type
 * its own email address, so neither a stray tap nor a borrowed phone does it.
 * Without an account it wipes what belongs to this browser.
 */
export function DeleteAccountCard({ email }: { email: string | null }) {
  const t = useTranslations("DeleteAccount");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const matches = email === null || typed.trim().toLowerCase() === email.toLowerCase();

  async function handleDelete(event: React.FormEvent) {
    event.preventDefault();
    if (!matches) return;
    setStatus("busy");
    setError(null);
    try {
      await deleteMyAccount(createClient(), email === null ? null : typed.trim());
      setStatus("done");
    } catch (err) {
      setStatus("idle");
      setError(rpcErrorCode(err) === "AC001" ? t("wrongEmail") : t("error"));
    }
  }

  function close() {
    // A full load, not a soft one: nothing of the deleted user may linger in memory.
    if (status === "done") window.location.assign("/");
    else setOpen(false);
  }

  return (
    <Card tone="chrome" className="mt-5 max-w-xl">
      <h2 className="font-display text-2xl uppercase">{email ? t("title") : t("titleAnonymous")}</h2>
      <p className="mt-2 text-base leading-relaxed text-text-primary/90">{email ? t("body") : t("bodyAnonymous")}</p>
      <Button variant="danger" className="mt-4" onClick={() => setOpen(true)}>{email ? t("open") : t("openAnonymous")}</Button>
      {open && (
        <Modal onClose={close} className="mx-auto max-h-fit w-full max-w-md overflow-y-auto p-6">
          {status === "done" ? (
            <div role="status">
              <h2 className="font-display text-3xl uppercase">{t("doneTitle")}</h2>
              <p className="mt-3 text-base leading-relaxed">{t("doneBody")}</p>
              <Button className="mt-5" onClick={close}>{t("home")}</Button>
            </div>
          ) : (
            <form onSubmit={handleDelete}>
              <h2 className="font-display text-3xl uppercase">{t("confirmTitle")}</h2>
              <p className="mt-3 text-base leading-relaxed">{t("what")}</p>
              <ul className="mt-2 list-disc pl-5 text-base leading-relaxed">
                {(t.raw("items") as string[]).map((item) => <li key={item}>{item}</li>)}
              </ul>
              <p className="mt-3 text-base font-bold">{t("forever")}</p>
              {email && (
                <label className="mt-4 flex flex-col gap-1.5 text-base font-bold">
                  {t("typeEmail", { email })}
                  <input
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    inputMode="email"
                    className="min-h-12 rounded-lg border-2 border-border bg-bg-primary px-3 text-base font-medium"
                  />
                </label>
              )}
              {error && <p role="alert" className="mt-3 text-base font-bold text-danger">{error}</p>}
              <div className="mt-5 flex flex-wrap gap-3">
                <Button type="submit" variant="danger" className="min-h-12" disabled={!matches || status === "busy"}>{status === "busy" ? t("busy") : t("confirm")}</Button>
                <Button type="button" variant="ghost" onClick={close}>{t("cancel")}</Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </Card>
  );
}
