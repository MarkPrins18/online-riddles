"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { getAccountStatus } from "@/lib/supabase/accountAuth";
import { getOverview, isAdmin, type Overview } from "@/lib/supabase/admin";
import { AccountModal } from "@/components/account/AccountModal";
import { Button } from "@/components/ui/Button";
import { CaseEditor } from "./CaseEditor";
import { CaseList } from "./CaseList";
import { ReportList } from "./ReportList";
import { WeeklyPlan } from "./WeeklyPlan";
import { dayLabel } from "./labels";

// The panel is for the people who run the site and is in Dutch only, so its
// texts live here instead of in messages/, which every visitor downloads.

type Tab = "start" | "zaken" | "planning" | "meldingen";
const TABS: Array<[Tab, string]> = [["start", "Overzicht"], ["zaken", "Zaken"], ["planning", "Weekplanning"], ["meldingen", "Meldingen"]];

/** Which screen is open lives in the address after #, so back, reload and a bookmark just work. */
function subscribe(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}
const readHash = () => window.location.hash.slice(1);

export function AdminClient() {
  const [access, setAccess] = useState<"checking" | "none" | "signedOut" | "admin" | "error">("checking");
  const [accountOpen, setAccountOpen] = useState(false);
  const [overview, setOverview] = useState<Overview | null>(null);
  const hash = useSyncExternalStore(subscribe, readHash, () => "");
  const [tab, detail] = (hash || "start").split("/") as [Tab | "zaak", string | undefined];

  const check = useCallback(async () => {
    try {
      const db = createClient();
      const status = await getAccountStatus(db);
      if (!status || status.isAnonymous) return setAccess("signedOut");
      setAccess((await isAdmin(db)) ? "admin" : "none");
    } catch {
      setAccess("error");
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the awaits inside check()
    void check();
  }, [check]);

  // Counts in the menu follow whatever you just did on another screen.
  useEffect(() => {
    if (access !== "admin") return;
    let cancelled = false;
    getOverview(createClient()).then((o) => !cancelled && setOverview(o)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [access, hash]);

  if (access !== "admin") {
    return (
      <div className="mx-auto max-w-md py-16">
        <h1 className="font-display text-5xl uppercase">Beheer</h1>
        <p role="status" className="mt-4 text-lg">
          {access === "checking" && "Even kijken wie je bent..."}
          {access === "signedOut" && "Log in met het e-mailadres van een beheerder."}
          {access === "none" && "Dit account is geen beheerder. Vraag iemand met toegang tot de database om je toe te voegen."}
          {access === "error" && "De verbinding lukte niet. Laad de pagina opnieuw."}
        </p>
        {(access === "signedOut" || access === "none") && (
          <Button className="mt-5" onClick={() => setAccountOpen(true)}>{access === "none" ? "Ander account" : "Inloggen"}</Button>
        )}
        {accountOpen && <AccountModal onClose={() => { setAccountOpen(false); void check(); }} />}
      </div>
    );
  }

  const badge: Partial<Record<Tab, number>> = { meldingen: overview?.openReports, zaken: overview?.inReview };
  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 py-4">
        <Link href="/" className="font-display text-[28px] uppercase">Detective<span className="text-accent">Nights</span></Link>
        <nav aria-label="Beheer" className="flex flex-wrap gap-x-5">
          {TABS.map(([key, label]) => {
            const active = tab === key || (tab === "zaak" && key === "zaken");
            return (
              <a key={key} href={`#${key}`} aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-1.5 text-base font-bold hover:text-accent ${active ? "text-accent" : ""}`}>
                {label}
                {!!badge[key] && <span className="rounded-full bg-paper px-2 text-sm text-ink">{badge[key]}</span>}
              </a>
            );
          })}
        </nav>
      </header>
      <div className="pt-4">
        {tab === "zaken" ? <CaseList initialState={detail ?? null} />
          : tab === "zaak" ? <CaseEditor key={detail} address={detail ?? ""} />
          : tab === "planning" ? <WeeklyPlan />
          : tab === "meldingen" ? <ReportList />
          : <Start overview={overview} />}
      </div>
    </>
  );
}

const TOTALS: Array<[string, string]> = [
  ["room_created", "kamers gemaakt"], ["case_solved", "zaken opgelost"], ["case_unsolved", "zaken niet opgelost"], ["card_told", "Vertelkaarten verteld"],
  ["weekly_started", "weekzaak begonnen"], ["weekly_solved", "weekzaak opgelost"], ["private_case_made", "eigen zaken gemaakt"], ["account_deleted", "accounts verwijderd"],
];

function Start({ overview }: { overview: Overview | null }) {
  if (!overview) return <p role="status" className="text-base text-text-secondary">Laden...</p>;
  const low = overview.weeklyAhead < 4;
  const todo: Array<[boolean, string, string]> = [
    [overview.openReports > 0, `${overview.openReports} ${overview.openReports === 1 ? "open melding" : "open meldingen"}`, "#meldingen"],
    [overview.inReview > 0, `${overview.inReview} ${overview.inReview === 1 ? "zaak wacht" : "zaken wachten"} op beoordeling`, "#zaken/draft"],
    [low, `Nog ${overview.weeklyAhead} ${overview.weeklyAhead === 1 ? "weekzaak" : "weekzaken"} op voorraad`, "#planning"],
  ];
  const open = todo.filter(([needed]) => needed);
  return (
    <div className="grid gap-5 md:grid-cols-2">
      <section className="rounded-[10px] border-2 border-border bg-bg-secondary p-6">
        <h1 className="font-display text-3xl uppercase">Te doen</h1>
        {open.length === 0 ? <p className="mt-3 text-base">Niets. Alles is bij.</p> : (
          <ul className="mt-3 flex flex-col">
            {open.map(([, label, href]) => (
              <li key={href}><a href={href} className="flex min-h-12 items-center justify-between gap-3 border-b border-dashed border-[#3a3a3a] text-lg font-bold hover:text-accent">{label}<span aria-hidden="true">→</span></a></li>
            ))}
          </ul>
        )}
        <p className="mt-5 text-base text-text-secondary">
          {overview.live} zaken staan live. {overview.weeklyUntil ? `De weekzaken zijn gevuld tot en met ${dayLabel(overview.weeklyUntil)}.` : "Er zijn nog geen weekzaken gepland."}
          {overview.weeklyUnplanned > 0 && ` ${overview.weeklyUnplanned} ${overview.weeklyUnplanned === 1 ? "weekzaak heeft" : "weekzaken hebben"} nog geen datum.`}
          {overview.drafts > 0 && ` ${overview.drafts} ${overview.drafts === 1 ? "concept is" : "concepten zijn"} nog in de maak.`}
        </p>
      </section>
      <section className="rounded-[10px] border-2 border-border bg-bg-secondary p-6">
        <h2 className="font-display text-3xl uppercase">Laatste 7 dagen</h2>
        <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 text-base">
          {TOTALS.map(([key, label]) => (
            <div key={key} className="contents"><dt className="border-b border-dashed border-[#3a3a3a] py-2">{label}</dt><dd className="border-b border-dashed border-[#3a3a3a] py-2 text-right font-bold tabular-nums">{overview.totals[key] ?? 0}</dd></div>
          ))}
        </dl>
        <p className="mt-3 text-sm text-text-secondary">Alleen aantallen. Er wordt niet bijgehouden van wie.</p>
      </section>
    </div>
  );
}
