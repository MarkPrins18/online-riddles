"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { HowToPlayButton } from "@/components/HowToPlayButton";

/**
 * The one header every page shares. Three places to go, all of them things you
 * can play or make; account and statistics live in the footer. The language
 * link is passed in because it works differently per route: pages under
 * [locale] switch by URL prefix, /room and /profile by cookie.
 */
// The neon flicker plays once per visit, not on every client-side navigation.
// Only ever set in an effect, so the server copy stays false.
let neonShown = false;

const LINK = "flex min-h-11 items-center text-text-primary hover:text-accent";

export function SiteHeader({ languageSwitcher }: { languageSwitcher?: ReactNode }) {
  const t = useTranslations("SiteHeader");
  const [flicker] = useState(() => !neonShown);
  useEffect(() => {
    neonShown = true;
  }, []);

  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-4 sm:py-[22px]">
      <Link href="/" className="font-display text-[28px] uppercase tracking-[0.02em] text-text-primary">
        Detective<span className={`text-accent ${flicker ? "neon-flicker" : ""}`}>Nights</span>
      </Link>
      {languageSwitcher && <div className="text-[15px] font-bold sm:order-last">{languageSwitcher}</div>}
      <nav aria-label={t("nav")} className="flex w-full flex-wrap items-center gap-x-[22px] text-[15px] font-bold sm:ml-auto sm:w-auto">
        <Link href="/cases" className={LINK}>{t("cases")}</Link>
        <Link href="/weekly" className={LINK}>{t("weekly")}</Link>
        <Link href="/create" className={LINK}>{t("make")}</Link>
        <HowToPlayButton variant="plain" className="min-h-11" />
      </nav>
    </header>
  );
}
