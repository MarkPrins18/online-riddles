import { useTranslations } from "next-intl";
import type { CaseCard } from "@/types/case";

/** What kind of case is this, in one quiet line. Sensitive content is always named, never hidden behind a tap. */
export function CaseLabels({
  card,
  showTheme = true,
}: {
  card: Pick<CaseCard, "difficulty" | "mood" | "minutes" | "familyFriendly" | "tags" | "theme">;
  showTheme?: boolean;
}) {
  const t = useTranslations("CaseLabels");
  const tDifficulty = useTranslations("Difficulty");
  const parts = [
    showTheme ? card.theme : null,
    tDifficulty(card.difficulty),
    card.minutes ? t("minutes", { count: card.minutes }) : null,
    card.familyFriendly ? t("family") : card.mood ? t(`mood_${card.mood}`) : null,
  ].filter(Boolean);

  return (
    <div className="text-sm font-bold text-text-secondary">
      <p>{parts.join(" · ")}</p>
      {card.tags.length > 0 && (
        <p className="mt-1 font-medium">
          {t("contains", { tags: card.tags.map((tag) => t(`tag_${tag}`)).join(", ") })}
        </p>
      )}
    </div>
  );
}
