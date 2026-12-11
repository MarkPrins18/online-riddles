"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { GameMode, RoomSettingsInput } from "@/types/room";
import type { Theme } from "@/types/puzzle";
import { listOfficialThemeOptions } from "@/lib/supabase/themes";
import { countPublishedCommunityPacks } from "@/lib/supabase/communityPacks";
import { listFavoritePackIds } from "@/lib/supabase/packFavorites";
import { ensureAnonymousSession } from "@/lib/supabase/authSession";
import { MIN_PLAYERS_FOR_SABOTEUR_MODE } from "@/lib/game/roles";
import { MIN_PLAYERS_FOR_SNIPPERS } from "@/lib/game/snippers";

type CommunityMode = "off" | "all" | "favorites";

type DurationLabelKey = "duration5" | "duration10" | "duration15" | "duration20" | "durationNone";

const DURATION_OPTIONS: Array<{ labelKey: DurationLabelKey; value: number | null }> = [
  { labelKey: "duration5", value: 300 },
  { labelKey: "duration10", value: 600 },
  { labelKey: "duration15", value: 900 },
  { labelKey: "duration20", value: 1200 },
  { labelKey: "durationNone", value: null },
];

const ROUND_COUNT_OPTIONS = [3, 5, 7, 10];
const TEAM_LIVES_OPTIONS = [3, 5, 8];

export function RoomSettingsForm({
  supabase,
  value,
  onChange,
  playerCount,
}: {
  supabase: SupabaseClient<Database>;
  value: RoomSettingsInput;
  onChange: (value: RoomSettingsInput) => void;
  playerCount?: number;
}) {
  const [officialThemes, setOfficialThemes] = useState<Theme[] | null>(null);
  const [communityPackCount, setCommunityPackCount] = useState<number | null>(null);
  const [favoritePackIds, setFavoritePackIds] = useState<Set<string> | null>(null);
  // Tracked separately from `value.communityPackIds` rather than derived from
  // it on every render — an empty favorites selection collapses to the same
  // `[]` as "off", so re-deriving the mode from `value` would be ambiguous.
  // This form is the only producer of a non-null, non-empty array, so the
  // one-time initial derivation below is safe.
  const [communityMode, setCommunityModeState] = useState<CommunityMode>(() =>
    value.communityPackIds === null ? "all" : value.communityPackIds.length === 0 ? "off" : "favorites"
  );
  const t = useTranslations("RoomSettingsForm");
  const locale = useLocale();

  useEffect(() => {
    let cancelled = false;
    listOfficialThemeOptions(supabase, locale).then((themes) => {
      if (cancelled) return;
      setOfficialThemes(themes);
      if (value.packThemeFilter.length === 0 && themes.length > 0) {
        onChange({ ...value, packThemeFilter: themes.map((theme) => theme.id) });
      }
    });
    countPublishedCommunityPacks(supabase).then((count) => {
      if (!cancelled) setCommunityPackCount(count);
    });
    ensureAnonymousSession(supabase)
      .then((userId) => listFavoritePackIds(supabase, userId))
      .then((favIds) => {
        if (!cancelled) setFavoritePackIds(favIds);
      });
    return () => {
      cancelled = true;
    };
    // Only load once on mount — re-running on every `value`/`onChange`
    // identity change would refetch needlessly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  // Reacts once the favorites finish loading — reads communityMode fresh at
  // that point, not a stale mount-time value, so it still applies correctly
  // even if the host picked "favorites" before this fetch resolved.
  useEffect(() => {
    if (favoritePackIds && communityMode === "favorites") {
      onChange({ ...value, communityPackIds: [...favoritePackIds] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [favoritePackIds]);

  function toggleTheme(themeId: string) {
    const isSelected = value.packThemeFilter.includes(themeId);
    const next = isSelected
      ? value.packThemeFilter.filter((id) => id !== themeId)
      : [...value.packThemeFilter, themeId];
    onChange({ ...value, packThemeFilter: next });
  }

  function setCommunityMode(mode: CommunityMode) {
    setCommunityModeState(mode);
    if (mode === "off") {
      onChange({ ...value, communityPackIds: [] });
    } else if (mode === "all") {
      onChange({ ...value, communityPackIds: null });
    } else {
      onChange({ ...value, communityPackIds: [...(favoritePackIds ?? [])] });
    }
  }

  const groupLegendClass = "mb-3 font-display text-xl uppercase text-text-primary";
  const fieldLegendClass = "mb-2 text-sm font-bold text-text-primary";

  // Snippers has no Verteller, so the classic-only modes (hardcore lives,
  // saboteur, coins) don't apply — coins are built into Snippers itself.
  function setGameMode(gameMode: GameMode) {
    onChange(
      gameMode === "snippers"
        ? { ...value, gameMode, hardcoreMode: false, saboteurMode: false, coinsMode: false }
        : { ...value, gameMode }
    );
  }

  const gameModes: Array<{ mode: GameMode; title: string; body: string }> = [
    { mode: "classic", title: t("modeClassicTitle"), body: t("modeClassicBody") },
    { mode: "snippers", title: t("modeSnippersTitle"), body: t("modeSnippersBody") },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Bottom border, not a top one on the next group: a fieldset's top
          border runs through its legend. */}
      <fieldset className="border-b-2 border-dashed border-[#3a3a3a] pb-5">
        <legend className={groupLegendClass}>{t("gameModeLegend")}</legend>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {gameModes.map(({ mode, title, body }) => (
            <label
              key={mode}
              className={`flex flex-1 cursor-pointer gap-3 rounded-lg border-2 p-3.5 ${
                value.gameMode === mode ? "border-accent" : "border-border hover:border-text-secondary"
              }`}
            >
              <input
                type="radio"
                name="game-mode"
                aria-label={title}
                className="mt-1 accent-accent"
                checked={value.gameMode === mode}
                onChange={() => setGameMode(mode)}
              />
              <span>
                <span className="block font-display text-lg uppercase tracking-[0.03em] text-text-primary">
                  {title}
                </span>
                <span className="mt-1 block text-sm text-text-secondary">{body}</span>
              </span>
            </label>
          ))}
        </div>
        {value.gameMode === "snippers" && playerCount !== undefined && playerCount < MIN_PLAYERS_FOR_SNIPPERS && (
          <p className="mt-2 text-sm text-danger">
            {t("snippersNeedsMorePlayers", { count: MIN_PLAYERS_FOR_SNIPPERS })}
          </p>
        )}
      </fieldset>

      <fieldset>
        <legend className={groupLegendClass}>{t("roundsLegend")}</legend>
        <div className="flex flex-col gap-3">
          <div>
            <label
              htmlFor="round-duration"
              className="mb-1 block text-sm font-bold text-text-secondary"
            >
              {t("durationLabel")}
            </label>
            <select
              id="round-duration"
              value={value.roundDurationSeconds === null ? "none" : value.roundDurationSeconds}
              onChange={(e) =>
                onChange({
                  ...value,
                  roundDurationSeconds: e.target.value === "none" ? null : Number(e.target.value),
                })
              }
              className="w-full rounded-lg border-2 border-border bg-bg-primary px-3 py-2 text-base text-text-primary focus:border-accent"
            >
              {DURATION_OPTIONS.map((option) => (
                <option key={option.labelKey} value={option.value === null ? "none" : option.value}>
                  {t(option.labelKey)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="round-count"
              className="mb-1 block text-sm font-bold text-text-secondary"
            >
              {t("roundCountLabel")}
            </label>
            <select
              id="round-count"
              value={value.maxRounds}
              onChange={(e) => onChange({ ...value, maxRounds: Number(e.target.value) })}
              className="w-full rounded-lg border-2 border-border bg-bg-primary px-3 py-2 text-base text-text-primary focus:border-accent"
            >
              {ROUND_COUNT_OPTIONS.map((count) => (
                <option key={count} value={count}>
                  {t("roundCountOption", { count })}
                </option>
              ))}
            </select>
          </div>
        </div>
      </fieldset>

      <div className="border-t-2 border-dashed border-[#3a3a3a] pt-4">
        <fieldset>
          <legend className={groupLegendClass}>{t("puzzlesLegend")}</legend>

          <fieldset>
            <legend className={fieldLegendClass}>{t("themesLegend")}</legend>
            {officialThemes === null ? (
              <p className="text-sm text-text-secondary">{t("themesLoading")}</p>
            ) : officialThemes.length === 0 ? (
              <p className="text-sm text-text-secondary">{t("themesEmpty")}</p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {officialThemes.map((theme) => (
                  <label key={theme.id} className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                    <input
                      type="checkbox"
                      className="accent-accent"
                      checked={value.packThemeFilter.includes(theme.id)}
                      onChange={() => toggleTheme(theme.id)}
                    />
                    {theme.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <div className="mt-3 border-t-2 border-dashed border-[#3a3a3a] pt-3">
            <fieldset>
              <legend className={fieldLegendClass}>{t("communityLegend")}</legend>
              {communityPackCount === null ? (
                <p className="text-sm text-text-secondary">{t("communityLoading")}</p>
              ) : communityPackCount === 0 ? (
                <p className="text-sm text-text-secondary">{t("communityEmpty")}</p>
              ) : (
                <>
                  <div className="flex flex-col gap-1.5">
                    <label className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                      <input
                        type="radio"
                        name="community-mode"
                        className="accent-accent"
                        checked={communityMode === "off"}
                        onChange={() => setCommunityMode("off")}
                      />
                      {t("communityOff")}
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                      <input
                        type="radio"
                        name="community-mode"
                        className="accent-accent"
                        checked={communityMode === "all"}
                        onChange={() => setCommunityMode("all")}
                      />
                      {t("communityToggle")}
                      <span className="text-sm text-text-secondary">({communityPackCount})</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                      <input
                        type="radio"
                        name="community-mode"
                        className="accent-accent"
                        disabled={!favoritePackIds || favoritePackIds.size === 0}
                        checked={communityMode === "favorites"}
                        onChange={() => setCommunityMode("favorites")}
                      />
                      {t("communityFavorites")}
                      {favoritePackIds && (
                        <span className="text-sm text-text-secondary">
                          ({favoritePackIds.size})
                        </span>
                      )}
                    </label>
                  </div>
                  {favoritePackIds && favoritePackIds.size === 0 && (
                    <p className="mt-2 text-base text-text-secondary">
                      {t("communityFavoritesEmpty")}
                    </p>
                  )}
                  <p className="mt-2 text-base text-text-secondary">{t("communityHint")}</p>
                </>
              )}
            </fieldset>
          </div>

          {officialThemes !== null &&
            communityPackCount !== null &&
            officialThemes.length + communityPackCount > 0 &&
            value.packThemeFilter.length === 0 &&
            (value.communityPackIds === null ? communityPackCount === 0 : value.communityPackIds.length === 0) && (
              <p className="mt-3 text-sm text-danger">{t("chooseThemeOrPack")}</p>
            )}
        </fieldset>
      </div>

      {value.gameMode === "classic" && (
        <div className="border-t-2 border-dashed border-[#3a3a3a] pt-4">
          <fieldset>
            <legend className={groupLegendClass}>{t("modesLegend")}</legend>
            <div className="flex flex-col divide-y divide-dashed divide-[#3a3a3a]">
              <div className="pb-3">
                <label className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    checked={value.hardcoreMode}
                    onChange={(e) => onChange({ ...value, hardcoreMode: e.target.checked })}
                  />
                  {t("hardcoreToggle")}
                </label>
                <p className="mt-2 text-base text-text-secondary">{t("hardcoreHint")}</p>

                {value.hardcoreMode && (
                  <div className="mt-3">
                    <label
                      htmlFor="team-lives"
                      className="mb-1 block text-sm font-bold text-text-secondary"
                    >
                      {t("teamLivesLabel")}
                    </label>
                    <select
                      id="team-lives"
                      value={value.teamLives}
                      onChange={(e) => onChange({ ...value, teamLives: Number(e.target.value) })}
                      className="w-full rounded-lg border-2 border-border bg-bg-primary px-3 py-2 text-base text-text-primary focus:border-accent"
                    >
                      {TEAM_LIVES_OPTIONS.map((count) => (
                        <option key={count} value={count}>
                          {t("teamLivesOption", { count })}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="py-3">
                <label className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    checked={value.saboteurMode}
                    onChange={(e) => onChange({ ...value, saboteurMode: e.target.checked })}
                  />
                  {t("saboteurToggle")}
                </label>
                <p className="mt-2 text-base text-text-secondary">{t("saboteurHint")}</p>
                {value.saboteurMode &&
                  playerCount !== undefined &&
                  playerCount < MIN_PLAYERS_FOR_SABOTEUR_MODE && (
                    <p className="mt-1 text-sm text-danger">
                      {t("saboteurNeedsMorePlayers", { count: MIN_PLAYERS_FOR_SABOTEUR_MODE })}
                    </p>
                  )}
              </div>

              <div className="pt-3">
                <label className="flex cursor-pointer items-center gap-2.5 text-base text-text-primary">
                  <input
                    type="checkbox"
                    className="accent-accent"
                    checked={value.coinsMode}
                    onChange={(e) => onChange({ ...value, coinsMode: e.target.checked })}
                  />
                  {t("coinsToggle")}
                </label>
                <p className="mt-2 text-base text-text-secondary">{t("coinsHint")}</p>
              </div>
            </div>
          </fieldset>
        </div>
      )}
    </div>
  );
}
