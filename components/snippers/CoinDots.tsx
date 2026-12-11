"use client";

import { useTranslations } from "next-intl";
import { COINS_MAX } from "@/lib/game/coins";

/** My coins as filled dots (yellow: they're mine to spend), with the number spelled out for screen readers. */
export function CoinDots({ coins }: { coins: number }) {
  const t = useTranslations("Snippers");
  const shown = Math.max(COINS_MAX, coins);

  return (
    <span className="flex items-center gap-1" role="img" aria-label={t("coinsLabel", { count: coins })}>
      {Array.from({ length: shown }, (_, i) => (
        <span
          key={i}
          className={`h-3 w-3 rounded-full border-2 ${i < coins ? "border-accent bg-accent" : "border-[#5a5a5a]"}`}
        />
      ))}
    </span>
  );
}
