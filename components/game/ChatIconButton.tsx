"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";

/** Opens the Overleg drawer — styled like the secondary buttons around it, with an unread count instead of a label since it sits in a tight row. */
export function ChatIconButton({
  onClick,
  unreadCount,
  className = "",
  compact = false,
}: {
  onClick: () => void;
  unreadCount: number;
  className?: string;
  /** Small chip matching CorkboardButton, for the game's status bar. */
  compact?: boolean;
}) {
  const t = useTranslations("ChatIconButton");
  const label = unreadCount > 0 ? t("openWithUnread", { count: unreadCount }) : t("open");
  const icon = (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      className="h-4 w-4"
      aria-hidden="true"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 4.5h14a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H8l-3.5 3v-3H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z"
      />
    </svg>
  );
  const badge = unreadCount > 0 && (
    <span className="absolute -right-1.5 -top-1.5 flex min-w-[1.15rem] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-extrabold leading-[1.15rem] text-ink">
      {unreadCount}
    </span>
  );

  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        className={`relative flex cursor-pointer items-center rounded-md border-2 border-[#3a3a3a] px-2.5 py-[3px] text-[#cfc7b5] transition-colors hover:border-accent hover:text-accent ${className}`}
      >
        {icon}
        {badge}
      </button>
    );
  }

  return (
    <Button
      type="button"
      variant="secondary"
      iconOnly
      onClick={onClick}
      aria-label={label}
      className={`relative ${className}`}
    >
      {icon}
      {badge}
    </Button>
  );
}
