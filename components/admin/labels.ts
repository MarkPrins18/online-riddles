import type { CaseKind, CaseState } from "@/lib/supabase/admin";

export const KIND: Record<CaseKind, string> = { classic: "Klassiek", witness: "Getuigen", weekly: "Weekzaak" };
export const STATE: Record<CaseState, string> = {
  live: "Live", planned: "Ingepland", unplanned: "Geen datum", offline: "Offline", suspended: "Offline na melding", new: "Nieuw concept",
};
export const REASON: Record<string, string> = {
  illogical: "De oplossing klopt niet", language: "Taalfout of onduidelijk", offensive: "Kwetsend of ongepast",
  private_info: "Iets persoonlijks", copyright: "Overgenomen", other: "Iets anders",
};
export const FIELD = "w-full rounded-lg border-2 border-border bg-bg-primary px-3 py-2.5 text-base font-medium text-text-primary focus:border-accent";

const dateFormat = new Intl.DateTimeFormat("nl", { weekday: "short", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
/** "2027-01-04" as "ma 4 januari 2027", without a time zone shifting it a day. */
export const dayLabel = (day: string) => dateFormat.format(new Date(`${day}T12:00:00Z`));

const momentFormat = new Intl.DateTimeFormat("nl", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const momentLabel = (iso: string) => momentFormat.format(new Date(iso));

/** The next Mondays from `from`, as yyyy-mm-dd. */
export function mondaysFrom(from: Date, count: number): string[] {
  const day = new Date(Date.UTC(from.getFullYear(), from.getMonth(), from.getDate()));
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7));
  return Array.from({ length: count }, (_, i) => {
    const monday = new Date(day);
    monday.setUTCDate(day.getUTCDate() + i * 7);
    return monday.toISOString().slice(0, 10);
  });
}

/** What went wrong, in words an admin can act on. The database writes these messages in Dutch. */
export function problemText(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (code && ["PC002", "AD404", "AD409", "AD403"].includes(code) && message) return message;
  return "Dat lukte niet. Controleer je verbinding en probeer het opnieuw.";
}
