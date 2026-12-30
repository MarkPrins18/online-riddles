"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Client } from "@/lib/supabase/rpc";
import { declareKnownCase } from "@/lib/supabase/caseFlow";
import { getErrorMessage } from "@/lib/errors";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

/** "I know this one": an honest way out that doesn't spoil it for the rest. */
export function KnownCaseControl({ supabase, roomId, alreadyAsked }: { supabase: Client; roomId: string; alreadyAsked: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = useTranslations("KnownCase");

  async function choose(choice: "co" | "skip") {
    setBusy(true);
    setError(null);
    try {
      await declareKnownCase(supabase, roomId, choice);
      setOpen(false);
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-9 cursor-pointer self-start text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-text-primary"
      >
        {alreadyAsked ? t("asked") : t("trigger")}
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} className="mx-auto max-h-fit w-full max-w-md p-6">
          <h2 className="font-display text-3xl uppercase">{t("heading")}</h2>
          <p className="mt-3 text-base leading-relaxed">{t("body")}</p>
          <div className="mt-5 flex flex-col gap-3">
            <Button className="min-h-12" disabled={busy} onClick={() => choose("co")}>{t("help")}</Button>
            <Button className="min-h-12" variant="secondary" disabled={busy} onClick={() => choose("skip")}>{t("skip")}</Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t("cancel")}</Button>
          </div>
          {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
        </Modal>
      )}
    </>
  );
}
