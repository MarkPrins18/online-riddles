"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { disableGoogleTag, trackPublicPage } from "@/lib/analytics/googleTag";
import { analyticsChoiceKey, publicPage } from "@/lib/analytics/publicPages";

const preferenceEvent = "ors-analytics-preference";
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(preferenceEvent, callback);
  window.addEventListener("pageshow", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(preferenceEvent, callback);
    window.removeEventListener("pageshow", callback);
  };
}
function getPreference() {
  try {
    const value = localStorage.getItem(analyticsChoiceKey);
    return value === "yes" || value === "no" ? value : null;
  } catch { return null; }
}
const getServerPreference = () => null;
// Same size and weight for both: saying no is as easy as saying yes.
const button = "min-h-11 flex-1 cursor-pointer rounded-md border-2 border-text-primary px-4 font-bold text-text-primary hover:border-accent hover:text-accent sm:flex-none";

export function PublicAnalytics({ measurementId, allowTracking }: { measurementId: string; allowTracking: boolean }) {
  const t = useTranslations("AnalyticsChoice");
  const path = usePathname();
  const choice = useSyncExternalStore(subscribe, getPreference, getServerPreference);
  const [settingsOpen, openSettings] = useState(false);
  const showBanner = allowTracking && publicPage(path) && choice === null;

  useEffect(() => {
    if (choice !== "yes") {
      disableGoogleTag(measurementId);
    } else if (allowTracking && publicPage(path)) {
      try { trackPublicPage(measurementId, path); } catch { /* Fail closed. */ }
    }
  }, [choice, path, allowTracking, measurementId]);

  function choose(value: "yes" | "no") {
    if (value === "no") disableGoogleTag(measurementId);
    try {
      localStorage.setItem(analyticsChoiceKey, value);
      window.dispatchEvent(new Event(preferenceEvent));
      openSettings(false);
      // A loaded Google script cannot be unloaded safely. On withdrawal,
      // rebuild this document without it; other open tabs receive 'storage'.
      if (value === "no" && allowTracking && document.getElementById("detective-nights-google-tag")) {
        window.location.reload();
      }
    } catch { /* Analytics stays off when we cannot store consent. */ }
  }

  return (
    <>
      <button type="button" className="inline-flex min-h-11 cursor-pointer items-center underline decoration-accent/60 underline-offset-4 hover:text-accent" onClick={() => openSettings(true)}>
        {t("settings")}
      </button>
      {(showBanner || settingsOpen) && (
        <div role="region" aria-label={t("settings")} className="fixed inset-x-0 bottom-0 z-50 border-t-2 border-border bg-bg-secondary px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] pt-3 text-left">
          <p className="max-w-[60em] text-sm font-medium text-text-primary">
            {t("message")}{" "}
            <Link href="/privacy" className="underline decoration-accent/60 hover:text-accent">{t("more")}</Link>
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => choose("no")}>{t("reject")}</button>
            <button type="button" className={button} onClick={() => choose("yes")}>{t("accept")}</button>
          </div>
        </div>
      )}
    </>
  );
}
