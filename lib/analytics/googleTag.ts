import { analyticsChoiceKey, publicPage } from "./publicPages";

type Tag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  gtag?: Tag;
} & Partial<Record<`ga-disable-${string}`, boolean>>;

const scriptId = "detective-nights-google-tag";
let lastPath: string | null = null;
const consentDefaults = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
} as const;

export function externalReferrer(referrer: string, origin: string) {
  try {
    const url = new URL(referrer);
    return url.origin !== origin && (url.protocol === "https:" || url.protocol === "http:") ? url.origin : "";
  } catch {
    return "";
  }
}

export function trackPublicPage(id: string, pathname: string | null) {
  const page = publicPage(pathname);
  if (!page || !/^G-[A-Z0-9]+$/.test(id) || lastPath === page.path ||
      localStorage.getItem(analyticsChoiceKey) !== "yes") return;
  if (window.location.search || window.location.hash) return;

  const w = window as unknown as AnalyticsWindow;
  const parameters = {
    page_location: new URL(page.path, window.location.origin).href,
    page_title: page.title,
    page_referrer: externalReferrer(document.referrer, window.location.origin),
  };
  w[`ga-disable-${id}`] = false;
  if (!document.getElementById(scriptId)) {
    const dataLayer = (w.dataLayer ??= []);
    // gtag.js expects the Arguments objects used by Google's standard snippet.
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      dataLayer.push(arguments);
    };
    w.gtag("consent", "default", { ...consentDefaults, analytics_storage: "denied" });
    w.gtag("consent", "update", { ...consentDefaults, analytics_storage: "granted" });
    w.gtag("js", new Date());
    w.gtag("config", id, {
      ...parameters,
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      cookie_domain: "none",
    });

    const script = document.createElement("script");
    script.async = true;
    script.id = scriptId;
    script.referrerPolicy = "no-referrer";
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    document.head.appendChild(script);
  }
  w.gtag?.("event", "page_view", { ...parameters, send_to: id });
  lastPath = page.path;
}

export function recordRoomCreated() {
  const id = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID;
  if (!id || !/^G-[A-Z0-9]+$/.test(id)) return;
  try {
    const w = window as unknown as AnalyticsWindow;
    const page = publicPage(window.location.pathname);
    if (!page || window.location.search || window.location.hash || w[`ga-disable-${id}`] ||
        localStorage.getItem(analyticsChoiceKey) !== "yes") return;
    w.gtag?.("event", "create_room", {
      page_location: new URL(page.path, window.location.origin).href,
      page_title: page.title,
      page_referrer: externalReferrer(document.referrer, window.location.origin),
      send_to: id,
    });
  } catch { /* Analytics must never interrupt the game. */ }
}

export function disableGoogleTag(id: string) {
  const w = window as unknown as AnalyticsWindow;
  w[`ga-disable-${id}`] = true;
  lastPath = null;
  const cookies = new Set(["_ga", `_ga_${id.slice(2)}`]);
  for (const name of cookies) document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax; Secure`;
}
