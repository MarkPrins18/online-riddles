"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import type { MoodFilter } from "@/types/case";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { nextCaseCard } from "@/lib/supabase/cards";
import { Button } from "@/components/ui/Button";

/** One tap to a case this phone hasn't told yet. */
export function TableStartButton({ mood = "dark", className = "", label }: { mood?: MoodFilter; className?: string; label?: string }) {
  const router = useRouter();
  const t = useTranslations("Cases");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function handleClick() {
    setBusy(true);
    setFailed(false);
    try {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const next = await nextCaseCard(supabase, mood);
      if (!next) throw new Error("none");
      router.push(`/cases/${next.slug}${next.isRepeat ? "?again=1" : ""}`);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <span className={`inline-flex flex-col gap-1 ${className}`}>
      <Button variant="secondary" className="min-h-12 w-full" onClick={handleClick} disabled={busy}>{busy ? t("picking") : (label ?? t("pick"))}</Button>
      {failed && <span role="alert" className="text-sm text-danger">{t("pickFailed")}</span>}
    </span>
  );
}
