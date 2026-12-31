"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { TypewriterText } from "@/components/motion/TypewriterText";

// A case counts as "just arrived" (so its story gets typed out) for this long
// after it started; a refresh later on shows it at once.
const TYPEWRITER_FRESH_MS = 30 * 1000;

/** The story everyone hears. Folds away to make room on a phone, and says so honestly if it's a repeat. */
export function CaseDossier({
  title,
  scenario,
  label,
  isRepeat = false,
  startedAt,
  now,
  children,
}: {
  title: string;
  scenario: string;
  label: string;
  isRepeat?: boolean;
  startedAt: string | null;
  now: number;
  children?: React.ReactNode;
}) {
  const t = useTranslations("CaseDossier");
  const [open, setOpen] = useState(true);
  const [animate] = useState(() => !!startedAt && now - new Date(startedAt).getTime() < TYPEWRITER_FRESH_MS);
  const [typed, setTyped] = useState(false);

  return (
    <section className="rounded-md border-2 border-border bg-bg-secondary px-5 py-5 sm:px-[30px] sm:py-[26px]">
      <p className="text-sm font-extrabold text-text-secondary">{label}</p>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="group mt-2 flex w-full cursor-pointer items-start justify-between gap-4 text-left"
      >
        <h1 className="title-stamp min-w-0 font-display text-[32px] uppercase leading-[0.98] sm:text-[46px]">{title}</h1>
        <span
          aria-hidden="true"
          className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-[#3a3a3a] text-text-secondary group-hover:border-accent group-hover:text-accent"
        >
          <svg viewBox="0 0 12 8" className={`h-2 w-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
            <path d="M1 1l5 5 5-5" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>
      {open && (
        <p className="mt-3 max-w-[40em] text-lg leading-[1.6] text-text-primary/95 sm:text-xl">
          <TypewriterText text={scenario} animate={animate && !typed} startDelayMs={450} onDone={() => setTyped(true)} />
        </p>
      )}
      {isRepeat && <p className="mt-3 border-l-4 border-text-primary pl-3 text-sm font-bold text-text-secondary">{t("repeat")}</p>}
      {children}
    </section>
  );
}
