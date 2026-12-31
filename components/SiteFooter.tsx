import type { ReactNode } from "react";
import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

const LINK = "inline-flex min-h-11 items-center underline decoration-accent/60 underline-offset-4 hover:text-accent";

/**
 * The quiet end of every page. The cookie notice is part of it now: it used to
 * float over the bottom of the screen, on top of the very buttons people came
 * for. Nothing here needs an answer, so nothing here gets in the way.
 */
export function SiteFooter({ analytics = null }: { /** The cookie settings, when visitor statistics are switched on for this site. */ analytics?: ReactNode }) {
  const t = useTranslations("SiteFooter");
  return (
    <footer className="mx-auto w-full max-w-[1228px] px-5 pb-8 sm:px-6 pt-10 text-sm font-bold text-text-secondary">
      <nav aria-label={t("nav")} className="flex flex-wrap gap-x-6 border-t-2 border-border pt-4">
        <Link href="/community" className={LINK}>{t("community")}</Link>
        {/* /profile lives outside [locale]; the locale-aware Link would send it to /nl/profile, which doesn't exist. */}
        <NextLink href="/profile" className={LINK}>{t("profile")}</NextLink>
        <Link href="/privacy" className={LINK}>{t("privacy")}</Link>
        {analytics}
      </nav>
      <p className="mt-2 max-w-[60em] font-medium">{analytics ? t("cookiesShort") : t("cookies")}</p>
    </footer>
  );
}
