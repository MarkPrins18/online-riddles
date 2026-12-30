"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { countSeenCases, forgetSeenCases } from "@/lib/supabase/seenCases";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

/** What this browser remembers so you don't get the same case twice, and the way to wipe it. */
export function MemoryCard() {
  const t = useTranslations("Memory");
  const [count, setCount] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createClient();
      await ensureAnonymousSession(supabase);
      const n = await countSeenCases(supabase);
      if (!cancelled) setCount(n);
    })().catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleForget() {
    if (!window.confirm(t("confirm"))) return;
    setFailed(false);
    try {
      const supabase = createClient();
      await forgetSeenCases(supabase, await ensureAnonymousSession(supabase));
      setCount(0);
    } catch {
      setFailed(true);
    }
  }

  return (
    <Card tone="chrome" className="mt-5 max-w-xl">
      <h2 className="font-display text-2xl uppercase">{t("title")}</h2>
      <p className="mt-2 text-base leading-relaxed text-text-primary/90">{t("body")}</p>
      {count !== null && <p role="status" className="mt-3 text-base font-bold">{t("count", { count })}</p>}
      {!!count && <Button variant="secondary" className="mt-4" onClick={handleForget}>{t("forget")}</Button>}
      {failed && <p role="alert" className="mt-3 text-sm text-danger">{t("error")}</p>}
    </Card>
  );
}
