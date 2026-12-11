"use client";

import { useTranslations } from "next-intl";
import type { Player } from "@/types/player";
import type { SnipperFragment } from "@/types/snippers";

/** After the reveal: the whole story in order, with who held each piece — the basis for the lie check. */
export function SnippersRevealFragments({ fragments, players }: { fragments: SnipperFragment[]; players: Player[] }) {
  const t = useTranslations("Snippers");
  if (fragments.length === 0) return null;

  return (
    <section aria-labelledby="snippers-reveal-heading">
      <h2 id="snippers-reveal-heading" className="mb-2.5 font-display text-xl uppercase text-text-primary">
        {t("revealHeading")}
      </h2>
      <ol className="flex flex-col gap-2">
        {[...fragments]
          .sort((a, b) => a.pos - b.pos)
          .map((fragment) => (
            <li key={fragment.pos} className="flex gap-3 rounded-sm bg-paper px-4 py-3 text-ink">
              <span className="shrink-0 font-display text-lg leading-6">#{fragment.pos}</span>
              <span className="flex-1 text-base font-medium leading-6">{fragment.fragment_text}</span>
              <span className="shrink-0 text-sm font-bold leading-6 text-ink/70">
                {players.find((p) => p.id === fragment.holder_id)?.name ?? "?"}
              </span>
            </li>
          ))}
      </ol>
    </section>
  );
}
