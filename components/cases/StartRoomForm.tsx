"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { createRoom } from "@/lib/supabase/rooms";
import { joinRoom } from "@/lib/supabase/players";
import { queueCase } from "@/lib/supabase/caseFlow";
import { storeName, storePlayerId } from "@/lib/session";
import { getErrorMessage } from "@/lib/errors";
import { useStoredName } from "@/lib/useStoredName";
import { Button } from "@/components/ui/Button";

/** From one case to a room with everyone's own phone. Whoever brings the case tells it. */
export function StartRoomForm({ source }: { source: { slug: string } | { token: string } }) {
  const router = useRouter();
  const t = useTranslations("StartRoom");
  const [name, setName] = useStoredName();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const userId = await ensureAnonymousSession(supabase);
      const hostId = crypto.randomUUID();
      const room = await createRoom(supabase, hostId);
      await joinRoom(supabase, room.id, name.trim(), true, userId, hostId);
      await queueCase(supabase, room.id, source);
      storePlayerId(room.code, hostId);
      storeName(name.trim());
      router.push(`/room/${room.code}`);
    } catch (err) {
      setError(getErrorMessage(err, t("error")));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-[1_1_180px] flex-col gap-1.5 text-sm font-bold text-text-secondary">
        {t("name")}
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
          autoComplete="nickname"
          className="min-h-12 rounded-lg border-2 border-border bg-bg-primary px-3 text-base font-medium text-text-primary focus:border-accent"
        />
      </label>
      <Button type="submit" variant="secondary" className="min-h-12 flex-auto" disabled={busy || !name.trim()}>{busy ? t("busy") : t("submit")}</Button>
      {error && <p role="alert" className="basis-full text-sm text-danger">{error}</p>}
    </form>
  );
}
