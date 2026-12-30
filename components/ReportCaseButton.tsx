"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { reportCase } from "@/lib/supabase/caseFlow";
import type { ReportReason } from "@/types/case";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

const REASONS: ReportReason[] = ["illogical", "language", "offensive", "private_info", "copyright", "other"];

/** "Something wrong with this case?" Works for official, private and in-room cases alike. */
export function ReportCaseButton({
  target,
  className = "",
}: {
  target: { slug: string } | { token: string } | { roomId: string };
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const t = useTranslations("Report");

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason) return;
    setStatus("sending");
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      await reportCase(supabase, reason, target, note);
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`cursor-pointer py-2 text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-text-primary ${className}`}
      >
        {t("trigger")}
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} className="mx-auto max-h-fit w-full max-w-md overflow-y-auto p-6">
          <h2 className="font-display text-3xl uppercase">{t("heading")}</h2>
          {status === "sent" ? (
            <>
              <p role="status" className="mt-3 text-base">{t("sent")}</p>
              <Button className="mt-5" onClick={() => setOpen(false)}>{t("close")}</Button>
            </>
          ) : (
            <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
              <fieldset className="flex flex-col gap-1">
                <legend className="sr-only">{t("heading")}</legend>
                {REASONS.map((option) => (
                  <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
                    <input
                      type="radio"
                      name="report-reason"
                      className="h-5 w-5 accent-accent"
                      checked={reason === option}
                      onChange={() => setReason(option)}
                    />
                    {t(`reason_${option}`)}
                  </label>
                ))}
              </fieldset>
              <label className="flex flex-col gap-1.5 text-sm font-bold text-text-secondary">
                {t("note")}
                <textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={500}
                  rows={2}
                  className="rounded-lg border-2 border-border bg-bg-primary px-3 py-2 text-base font-medium text-text-primary"
                />
              </label>
              {status === "failed" && <p role="alert" className="text-sm text-danger">{t("failed")}</p>}
              <div className="flex gap-3">
                <Button type="submit" disabled={!reason || status === "sending"}>{t("submit")}</Button>
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>{t("close")}</Button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
