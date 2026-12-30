"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Theme } from "@/types/puzzle";
import type { DifficultyPref, MoodFilter } from "@/types/case";
import type { GameMode, RoomSettingsInput } from "@/types/room";
import { listOfficialThemeOptions } from "@/lib/supabase/themes";
import { countPublishedCommunityPacks } from "@/lib/supabase/communityPacks";
import { DURATION_OPTIONS, MIN_PLAYERS, ROUND_COUNT_OPTIONS, TEAM_LIVES_OPTIONS } from "@/lib/game/settings";
import { MIN_PLAYERS_FOR_SABOTEUR_MODE } from "@/lib/game/roles";

const LEGEND = "mb-2.5 font-display text-xl uppercase text-text-primary";
const SELECT = "min-h-11 w-full rounded-lg border-2 border-border bg-bg-primary px-3 py-2 text-base text-text-primary focus:border-accent";
const MOODS: MoodFilter[] = ["family", "mild", "dark", "all"];
const DIFFICULTIES: DifficultyPref[] = ["mixed", "easy", "medium", "hard"];
type RuleKey = "competitive" | "hardcoreMode" | "saboteurMode" | "coinsMode" | "corkboardMode";
const RULES: RuleKey[] = ["competitive", "hardcoreMode", "saboteurMode", "coinsMode", "corkboardMode"];

/**
 * Everything a host can change, for hosts who go looking for it. The lobby
 * keeps this folded away and starts fine without it. Ordered by how often a
 * group wants it; the extra rules come last, behind one more tap.
 */
export function RoomSettingsForm({
  supabase,
  value,
  onChange,
  playerCount,
}: {
  supabase: SupabaseClient<Database>;
  value: RoomSettingsInput;
  onChange: (value: RoomSettingsInput) => void;
  playerCount: number;
}) {
  const t = useTranslations("RoomSettingsForm");
  const locale = useLocale();
  const [themes, setThemes] = useState<Theme[]>([]);
  const [communityCount, setCommunityCount] = useState(0);
  const set = (patch: Partial<RoomSettingsInput>) => onChange({ ...value, ...patch });

  useEffect(() => {
    let cancelled = false;
    listOfficialThemeOptions(supabase, locale).then((list) => !cancelled && setThemes(list)).catch(() => undefined);
    countPublishedCommunityPacks(supabase).then((n) => !cancelled && setCommunityCount(n)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [supabase, locale]);

  const radio = <T extends string>(name: string, options: T[], current: T, pick: (v: T) => void, label: (v: T) => string, hint?: (v: T) => string) => (
    <div className="grid gap-2 sm:grid-cols-2">
      {options.map((option) => (
        <label
          key={option}
          className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 px-3.5 py-2.5 ${current === option ? "border-accent" : "border-border hover:border-text-secondary"}`}
        >
          <input type="radio" name={name} className="h-5 w-5 shrink-0 accent-accent" checked={current === option} onChange={() => pick(option)} />
          <span className="leading-snug">
            <span className="block text-base font-bold">{label(option)}</span>
            {hint && <span className="block text-sm text-text-secondary">{hint(option)}</span>}
          </span>
        </label>
      ))}
    </div>
  );

  // No filter means every theme, so an empty list is "all" rather than "none".
  const isThemeOn = (id: string) => value.packThemeFilter.length === 0 || value.packThemeFilter.includes(id);
  function toggleTheme(id: string) {
    const on = themes.map((x) => x.id).filter(isThemeOn);
    const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
    if (next.length === 0) return; // the last one stays on: a room needs cases
    set({ packThemeFilter: next.length === themes.length ? [] : next });
  }

  return (
    <div className="flex flex-col gap-7">
      <fieldset>
        <legend className={LEGEND}>{t("gameModeLegend")}</legend>
        {radio<GameMode>(
          "game-mode",
          ["classic", "witness"],
          value.gameMode,
          (gameMode) => set({ gameMode }),
          (m) => t(`mode_${m === "witness" ? "witness" : "classic"}`),
          (m) => t(`mode_${m === "witness" ? "witness" : "classic"}_hint`)
        )}
        {value.gameMode === "witness" && playerCount < MIN_PLAYERS.witness && (
          <p className="mt-2 text-sm font-bold text-text-secondary">{t("witnessPlayers", { count: MIN_PLAYERS.witness })}</p>
        )}
      </fieldset>

      <fieldset>
        <legend className={LEGEND}>{t("moodLegend")}</legend>
        {radio("mood", MOODS, value.moodFilter, (moodFilter) => set({ moodFilter }), (m) => t(`mood_${m}`), (m) => t(`mood_${m}_hint`))}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-bold text-text-secondary">
          {t("roundCountLabel")}
          <select value={value.maxRounds} onChange={(e) => set({ maxRounds: Number(e.target.value) })} className={SELECT}>
            {ROUND_COUNT_OPTIONS.map((count) => <option key={count} value={count}>{t("roundCountOption", { count })}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-bold text-text-secondary">
          {t("difficultyLabel")}
          <select value={value.difficultyPref} onChange={(e) => set({ difficultyPref: e.target.value as DifficultyPref })} className={SELECT}>
            {DIFFICULTIES.map((d) => <option key={d} value={d}>{t(`difficulty_${d}`)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-bold text-text-secondary">
          {t("durationLabel")}
          <select
            value={value.roundDurationSeconds ?? "none"}
            onChange={(e) => set({ roundDurationSeconds: e.target.value === "none" ? null : Number(e.target.value) })}
            className={SELECT}
          >
            {DURATION_OPTIONS.map((o) => <option key={o.labelKey} value={o.value ?? "none"}>{t(o.labelKey)}</option>)}
          </select>
        </label>
      </div>

      {value.gameMode === "classic" && (
        <details className="rounded-lg border-2 border-border px-4 py-3">
          <summary className="min-h-8 cursor-pointer text-base font-bold">{t("moreLegend")}</summary>
          <div className="mt-4 flex flex-col gap-6">
            {themes.length > 1 && (
              <fieldset>
                <legend className="mb-1 text-sm font-extrabold text-text-secondary">{t("themesLegend")}</legend>
                <div className="flex flex-wrap gap-x-6">
                  {themes.map((theme) => (
                    <label key={theme.id} className="flex min-h-11 cursor-pointer items-center gap-2.5 text-base">
                      <input type="checkbox" className="h-5 w-5 accent-accent" checked={isThemeOn(theme.id)} onChange={() => toggleTheme(theme.id)} />
                      {theme.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {communityCount > 0 && (
              <label className="flex min-h-11 cursor-pointer items-start gap-3 text-base">
                <input
                  type="checkbox"
                  className="mt-0.5 h-5 w-5 shrink-0 accent-accent"
                  checked={value.communityPackIds === null || value.communityPackIds.length > 0}
                  onChange={(e) => set({ communityPackIds: e.target.checked ? null : [] })}
                />
                <span>
                  <span className="block font-bold">{t("communityToggle", { count: communityCount })}</span>
                  <span className="block text-sm text-text-secondary">{t("communityHint")}</span>
                </span>
              </label>
            )}
            <fieldset>
              <legend className="mb-1 text-sm font-extrabold text-text-secondary">{t("rulesLegend")}</legend>
              <p className="text-sm text-text-secondary">{t("rulesHint")}</p>
              {RULES.map((rule) => (
                <div key={rule} className="border-b border-dashed border-[#3a3a3a] py-2.5 last:border-b-0">
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 text-base">
                    <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-accent" checked={value[rule]} onChange={(e) => set({ [rule]: e.target.checked })} />
                    <span>
                      <span className="block font-bold">{t(`rule_${rule}`)}</span>
                      <span className="block text-sm text-text-secondary">{t(`rule_${rule}_hint`)}</span>
                    </span>
                  </label>
                  {rule === "hardcoreMode" && value.hardcoreMode && (
                    <label className="mt-2 flex flex-col gap-1.5 pl-8 text-sm font-bold text-text-secondary">
                      {t("teamLivesLabel")}
                      <select value={value.teamLives} onChange={(e) => set({ teamLives: Number(e.target.value) })} className={SELECT}>
                        {TEAM_LIVES_OPTIONS.map((count) => <option key={count} value={count}>{t("teamLivesOption", { count })}</option>)}
                      </select>
                    </label>
                  )}
                  {rule === "saboteurMode" && value.saboteurMode && playerCount < MIN_PLAYERS_FOR_SABOTEUR_MODE && (
                    <p className="pl-8 text-sm font-bold text-text-secondary">{t("saboteurPlayers", { count: MIN_PLAYERS_FOR_SABOTEUR_MODE })}</p>
                  )}
                </div>
              ))}
            </fieldset>
          </div>
        </details>
      )}
    </div>
  );
}
