"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";

const MORE = ["narrator", "facts", "stuck", "witness", "extra"] as const;

/** The whole game in three sentences. Shown where people wait, so nobody has to look it up. */
export function HowToPlaySummary({ mode = "classic" }: { mode?: "classic" | "witness" }) {
  const t = useTranslations("HowToPlay");
  return (
    <section className="rounded-xl border-2 border-border p-5">
      <h2 className="font-display text-xl uppercase text-text-primary">{mode === "witness" ? t("shortWitness") : t("short")}</h2>
      <ol className="mt-3 flex flex-col gap-2.5">
        {[1, 2, 3].map((step) => (
          <li key={step} className="flex gap-3 text-base leading-snug">
            <span aria-hidden="true" className="font-display text-lg leading-none text-[#a39b8b]">{step}</span>
            {t(`${mode}${step}`)}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "How does this work?" as a self-contained trigger plus modal, so opening it never costs anyone their place. */
export function HowToPlayButton({ className = "", variant = "underlined" }: { className?: string; variant?: "underlined" | "plain" }) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("HowToPlay");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`cursor-pointer font-bold hover:text-accent ${variant === "plain" ? "text-[15px] text-text-primary" : "text-sm text-text-secondary underline decoration-accent/60"} ${className}`}
      >
        {t("trigger")}
      </button>
      {open && (
        <Modal onClose={() => setOpen(false)} className="mx-auto w-full max-w-xl">
          <div className="flex items-center justify-between gap-3 border-b-2 border-border px-6 py-4">
            <h2 className="font-display text-3xl uppercase tracking-wide text-text-primary">{t("trigger")}</h2>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t("close")}</Button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-6 py-6">
            <HowToPlaySummary />
            {MORE.map((topic) => (
              <details key={topic} className="rounded-xl border-2 border-border px-5 py-3.5">
                <summary className="min-h-7 cursor-pointer text-base font-bold">{t(`${topic}Title`)}</summary>
                <p className="mt-2 text-base leading-relaxed text-text-primary/90">{t(`${topic}Body`)}</p>
              </details>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
