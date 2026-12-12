"use client";

import { useTranslations } from "next-intl";
import type { SnipperFragment } from "@/types/snippers";

/**
 * My secret fragments this round, as torn-off strips of cream paper (cream:
 * these are confirmed facts). Numbered, because the solve screen asks for
 * fragment 1 to 6 in story order.
 */
export function SnippersHand({ fragments, loaded }: { fragments: SnipperFragment[]; loaded: boolean }) {
  const t = useTranslations("Snippers");

  return (
    <section aria-labelledby="snippers-hand-heading" data-snippers-hand>
      <div className="mb-2.5 flex items-baseline justify-between gap-3">
        <h2 id="snippers-hand-heading" className="font-display text-xl uppercase text-text-primary">
          {t("handHeading")}
        </h2>
        <p className="text-sm text-text-secondary">{t("handSecret")}</p>
      </div>
      {!loaded ? (
        <p className="text-sm text-text-secondary">{t("handLoading")}</p>
      ) : fragments.length === 0 ? (
        <p className="text-sm text-text-secondary">{t("handEmpty")}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {fragments.map((fragment, index) => (
            <li
              key={fragment.pos}
              className="flex gap-3 rounded-sm bg-paper px-4 py-3 text-ink shadow-[0_2px_0_rgba(0,0,0,0.35)]"
              style={{ transform: `rotate(${index % 2 === 0 ? -0.4 : 0.5}deg)` }}
            >
              <span className="shrink-0 font-display text-lg leading-6">#{fragment.pos}</span>
              <span className="text-base font-medium leading-6">{fragment.fragment_text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
