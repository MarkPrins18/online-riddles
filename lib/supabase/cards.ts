import { callRpc, type Client } from "./rpc";
import type { CaseCard, MoodFilter, PrivateCase, TellerSheet, WeeklyCase, WeeklyListItem } from "@/types/case";
import type { PuzzleDifficulty } from "@/types/puzzle";

export const CARDS_PER_PAGE = 24;

export function getCaseCard(supabase: Client, slug: string, locale: string): Promise<CaseCard | null> {
  return callRpc(supabase, "get_case_card", { slug_input: slug, locale_input: locale });
}

export function listCaseCards(
  supabase: Client,
  locale: string,
  filter: { mood?: "family" | "mild" | "dark" | "intense" | null; difficulty?: PuzzleDifficulty | null } = {},
  offset = 0,
  limit = CARDS_PER_PAGE
): Promise<CaseCard[]> {
  return callRpc(supabase, "list_case_cards", {
    locale_input: locale,
    mood_input: filter.mood ?? null,
    difficulty_input: filter.difficulty ?? null,
    limit_input: limit,
    offset_input: offset,
  });
}

/** Marks the case as seen on this device and returns everything the storyteller needs. */
export function openCaseCard(supabase: Client, slug: string, locale: string): Promise<TellerSheet | null> {
  return callRpc(supabase, "open_case_card", { slug_input: slug, locale_input: locale });
}

export function nextCaseCard(
  supabase: Client,
  mood: MoodFilter,
  excludeSlug: string | null = null
): Promise<{ slug: string; isRepeat: boolean } | null> {
  return callRpc(supabase, "next_case_card", {
    mood_input: mood,
    difficulty_input: null,
    exclude_slug: excludeSlug,
  });
}

export function getWeeklyCase(supabase: Client, slug: string | null, locale: string): Promise<WeeklyCase | null> {
  return callRpc(supabase, "get_weekly_case", { slug_input: slug, locale_input: locale });
}

export function listWeeklyCases(supabase: Client, locale: string): Promise<WeeklyListItem[]> {
  return callRpc(supabase, "list_weekly_cases", { locale_input: locale });
}

export function playWeeklyCase(
  supabase: Client,
  slug: string,
  action: "ask" | "hint" | "solve" | "give_up",
  value: number[],
  locale: string
): Promise<WeeklyCase | null> {
  return callRpc(supabase, "play_weekly_case", {
    slug_input: slug,
    action_input: action,
    value_input: value,
    locale_input: locale,
  });
}

export type PrivateCaseInput = {
  id: string | null;
  locale: string;
  title: string;
  scenario: string;
  solution: string;
  facts: string[];
  hints: string[];
};

export function savePrivateCase(
  supabase: Client,
  input: PrivateCaseInput
): Promise<{ id: string; token: string | null }> {
  return callRpc(supabase, "save_private_case", {
    id_input: input.id,
    locale_input: input.locale,
    title_input: input.title,
    scenario_input: input.scenario,
    solution_input: input.solution,
    facts_input: input.facts,
    hints_input: input.hints,
  });
}

export function listMyPrivateCases(supabase: Client): Promise<PrivateCase[]> {
  return callRpc(supabase, "list_my_private_cases");
}

export type PrivateCaseView = {
  title: string;
  scenario: string;
  locale: string;
  isOwner: boolean;
  suspended: boolean;
  coreFacts: number;
};

export function getPrivateCase(supabase: Client, token: string): Promise<PrivateCaseView | null> {
  return callRpc(supabase, "get_private_case", { token_input: token });
}

export function openPrivateCase(supabase: Client, token: string): Promise<TellerSheet | null> {
  return callRpc(supabase, "open_private_case", { token_input: token });
}

/** Off kills every copy of the link; on hands out a new one. */
export function setPrivateLink(supabase: Client, id: string, active: boolean): Promise<string | null> {
  return callRpc(supabase, "set_private_link", { id_input: id, active_input: active });
}

export function deletePrivateCase(supabase: Client, id: string): Promise<void> {
  return callRpc(supabase, "delete_private_case", { id_input: id });
}
