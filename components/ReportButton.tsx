"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { reportContent, type ReportTarget } from "@/lib/supabase/caseFlow";
import type { ReportReason } from "@/types/case";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

const REASONS: Record<ReportTarget["kind"], ReportReason[]> = {
  case: ["illogical", "language", "offensive", "private_info", "copyright", "other"],
  pack: ["offensive", "private_info", "copyright", "other"],
  chat: ["offensive", "private_info", "other"],
  player: ["offensive", "private_info", "other"],
};

/** "Something wrong with this?" as a quiet link that opens the form. */
export function ReportButton({ item, className = "" }: { item: ReportTarget; className?: string }) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("Report");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`cursor-pointer py-2 text-sm font-bold text-text-secondary underline underline-offset-2 hover:text-text-primary ${className}`}
      >
        {t(`trigger_${item.kind}`)}
      </button>
      {open && <ReportDialog item={item} onClose={() => setOpen(false)} />}
    </>
  );
}

/** One form for cases, packs, chat messages and names. */
export function ReportDialog({ item, onClose }: { item: ReportTarget; onClose: (reported: boolean) => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "failed">("idle");
  const t = useTranslations("Report");

  const close = () => onClose(status === "sent");

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!reason) return;
    setStatus("sending");
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      await reportContent(supabase, item, reason, note.trim());
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <Modal onClose={close} className="mx-auto max-h-fit w-full max-w-md overflow-y-auto p-6">
      <h2 className="font-display text-3xl uppercase">{t(`heading_${item.kind}`)}</h2>
      {status === "sent" ? (
        <>
          <p role="status" className="mt-3 text-base">
            {item.kind === "chat" || item.kind === "player" ? t("sentRoom") : t("sent")}
          </p>
          <Button className="mt-5" onClick={close}>
            {t("close")}
          </Button>
        </>
      ) : (
        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <fieldset className="flex flex-col gap-1">
            <legend className="sr-only">{t(`heading_${item.kind}`)}</legend>
            {REASONS[item.kind].map((option) => (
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
          {status === "failed" && (
            <p role="alert" className="text-sm text-danger">
              {t("failed")}
            </p>
          )}
          <div className="flex gap-3">
            <Button type="submit" disabled={!reason || status === "sending"}>
              {t("submit")}
            </Button>
            <Button type="button" variant="ghost" onClick={close}>
              {t("close")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
