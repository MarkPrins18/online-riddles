"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { Guess } from "@/types/guess";
import { Badge } from "@/components/ui/Badge";

/**
 * Private to the guessing player: shows only their own latest guess and
 * whether the Verteller has reviewed it yet. Other players never see this.
 */
export function MyGuessFeedback({
  guesses,
  playerId,
}: {
  guesses: Guess[];
  playerId: string;
}) {
  const own = guesses.filter((g) => g.player_id === playerId);
  const latest = own[own.length - 1];
  const t = useTranslations("MyGuessFeedback");
  // Shake only for a verdict that comes in while you're watching, not for
  // the one that was already there when the page loaded.
  const [verdictAtMount] = useState(() => (latest ? `${latest.id}:${latest.status}` : null));

  if (!latest) return null;
  const shake = latest.status === "incorrect" && `${latest.id}:${latest.status}` !== verdictAtMount;

  return (
    <p className="mt-2 text-sm text-text-secondary">
      {t("latestGuess", { text: latest.text })}{" "}
      {latest.status === "pending" && <Badge tone="neutral">{t("pending")}</Badge>}
      {latest.status === "incorrect" && (
        <span key={latest.id} className={shake ? "head-shake" : undefined}>
          <Badge tone="danger">{t("incorrect")}</Badge>
        </span>
      )}
    </p>
  );
}
