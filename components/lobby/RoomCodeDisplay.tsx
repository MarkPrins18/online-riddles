"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { ShareButton } from "@/components/ShareButton";
import { SplitFlapText } from "@/components/motion/SplitFlapText";
import { QRCodeSVG } from "qrcode.react";

const noopSubscribe = () => () => {};

/**
 * The page's origin, or null during SSR/hydration — read through
 * useSyncExternalStore so server and first client render agree (no QR on
 * either) instead of mismatching on `window`.
 */
function useOrigin(): string | null {
  return useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => null
  );
}

export function RoomCodeDisplay({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const t = useTranslations("RoomCodeDisplay");
  const origin = useOrigin();

  async function handleCopy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-6">
      <div className="flex flex-col items-start gap-4">
        <button
          type="button"
          onClick={handleCopy}
          className="group flex cursor-pointer flex-col items-start gap-1 text-left"
          aria-label={t("ariaLabel")}
        >
          <span className="text-sm font-extrabold text-text-secondary">{t("label")}</span>
          <span className="font-display text-6xl leading-none tracking-[0.06em] sm:text-7xl">
            <SplitFlapText text={code} />
          </span>
          <span className="text-sm font-bold text-text-secondary underline decoration-2 underline-offset-2 group-hover:text-accent">
            {copied ? t("copied") : t("copyPrompt")}
          </span>
        </button>
        {origin && (
          <ShareButton variant="primary" text={t("shareText")} url={`${origin}/room/${code}`} label={t("shareLink")} moment="invite_shared" className="[&_button]:min-h-12 [&_button]:text-xl" />
        )}
      </div>
      {/* For players at the same table: point a phone camera at the screen
        instead of typing the code. Ink on paper with a quiet zone — a QR in
        the app's light-on-dark colors is inverted, which many scanners
        refuse to read. */}
      {origin && (
        <figure className="flex flex-col items-start gap-2">
          <div className="rounded-md bg-paper p-2.5">
            <QRCodeSVG
              value={`${origin}/room/${code}`}
              size={132}
              bgColor="#f3e9d2"
              fgColor="#111111"
              marginSize={0}
              title={t("qrLabel")}
            />
          </div>
          <figcaption className="text-sm font-bold text-text-secondary">{t("qrCaption")}</figcaption>
        </figure>
      )}
    </div>
  );
}
