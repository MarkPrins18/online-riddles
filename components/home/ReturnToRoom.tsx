"use client";

import { useEffect, useState } from "react";
import NextLink from "next/link";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { getRoomByCode } from "@/lib/supabase/rooms";
import { clearStoredPlayerId, getLastRoomCode } from "@/lib/session";

/** Closed the tab, or pressed "back" too often? Your seat is still there. */
export function ReturnToRoom() {
  const t = useTranslations("HomePage");
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    const last = getLastRoomCode();
    if (!last) return;
    let cancelled = false;
    getRoomByCode(createClient(), last)
      .then((room) => {
        if (cancelled) return;
        if (!room) clearStoredPlayerId(last);
        else if (room.status !== "finished") setCode(last);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!code) return null;
  return (
    <NextLink href={`/room/${code}`} className="mb-5 flex min-h-12 items-center justify-between gap-4 rounded-[10px] border-2 border-text-primary bg-bg-secondary px-5 py-3 text-base font-bold hover:border-accent hover:text-accent">
      <span>{t("returnToRoom", { code })}</span>
      <span aria-hidden="true">→</span>
    </NextLink>
  );
}
