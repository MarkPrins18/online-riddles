"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { analyticsChoiceKey, analyticsClientKey, analyticsSessionKey, publicPage } from "@/lib/analytics/publicPages";

const preferenceEvent = "ors-analytics-preference";
function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(preferenceEvent, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(preferenceEvent, callback);
  };
}
function getPreference() {
  try {
    const value = localStorage.getItem(analyticsChoiceKey);
    if (value === "yes") return document.cookie.split("; ").includes("ors-analytics-consent=yes") ? "yes" : null;
    return value === "no" ? "no" : null;
  } catch { return null; }
}
const getServerPreference = () => null;
const button = "cursor-pointer rounded-md border border-border px-3 py-1.5 font-bold hover:border-accent focus-visible:outline-2";

export function PublicAnalytics() {
  const t = useTranslations("CookieNoticeBanner");
  const path = usePathname();
  const choice = useSyncExternalStore(subscribe, getPreference, getServerPreference);
  const [settingsOpen, openSettings] = useState(false);
  const lastPath = useRef<string | null>(null);
  const page = publicPage(path);

  useEffect(() => {
    const currentPage = publicPage(path);
    if (!currentPage || choice !== "yes") {
      lastPath.current = null;
      return;
    }
    if (lastPath.current === path) return;
    try {
      let clientId = localStorage.getItem(analyticsClientKey);
      if (!clientId) {
        clientId = crypto.randomUUID();
        localStorage.setItem(analyticsClientKey, clientId);
      }
      const now = Math.floor(Date.now() / 1000);
      const [previousId, previousSeen] = (sessionStorage.getItem(analyticsSessionKey) ?? "").split(":").map(Number);
      const sessionId = previousId && now >= previousSeen && now - previousSeen < 1800 ? previousId : now;
      sessionStorage.setItem(analyticsSessionKey, `${sessionId}:${now}`);
      lastPath.current = path;
      void fetch("/api/analytics/page-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pathname: currentPage.path, clientId, sessionId }),
        referrerPolicy: "no-referrer",
        keepalive: true,
      }).catch(() => undefined);
    } catch { /* Storage restrictions should not prevent use of the site. */ }
  }, [choice, path]);

  function choose(value: "yes" | "no") {
    try {
      localStorage.setItem(analyticsChoiceKey, value);
      document.cookie = `ors-analytics-consent=${value}; Path=/; Max-Age=${value === "yes" ? 31536000 : 0}; SameSite=Strict; Secure`;
      if (value === "no") {
        localStorage.removeItem(analyticsClientKey);
        sessionStorage.removeItem(analyticsSessionKey);
      }
      window.dispatchEvent(new Event(preferenceEvent));
      openSettings(false);
    } catch { /* Fail closed if storing the choice is not possible. */ }
  }

  return (
    <>
      <button type="button" className="ml-3 cursor-pointer underline decoration-accent/60 hover:text-accent" onClick={() => openSettings(true)}>
        {t("settings")}
      </button>
      {((page && choice === null) || settingsOpen) && (
        <div role="region" aria-label={t("settings")} className="fixed inset-x-0 bottom-0 z-50 border-t-2 border-border bg-bg-secondary px-4 py-3 text-left">
          <p className="text-sm text-text-secondary">
            {t("analyticsMessage")}{" "}
            <Link href="/privacy" className="underline decoration-accent/60 hover:text-accent">{t("linkLabel")}</Link>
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
