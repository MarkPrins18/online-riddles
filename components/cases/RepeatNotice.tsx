"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";

const noop = () => () => {};

/** Honest about running out: this device has told every case that fits, so this is the one from longest ago. */
export function RepeatNotice() {
  const t = useTranslations("Cases");
  const isRepeat = useSyncExternalStore(noop, () => new URLSearchParams(window.location.search).has("again"), () => false);
  if (!isRepeat) return null;
  return <p role="status" className="mx-auto mb-2 mt-3 max-w-2xl border-l-4 border-text-primary pl-3 text-base font-bold">{t("repeat")}</p>;
}
