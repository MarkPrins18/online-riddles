import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { SNIPPERS_FRAGMENT_COUNT } from "@/lib/game/snippers";

export type FragmentInput = { text: string; options: string[]; correct: number };

/** packs/fragments/<slug>.json: puzzles matched to the pack by their Dutch title. */
export type PuzzleFragmentsPayload = {
  pack: string;
  puzzles: { title: string; fragments: Record<string, FragmentInput[]> }[];
};

export function validatePuzzleFragmentsPayload(raw: unknown): PuzzleFragmentsPayload {
  const errors: string[] = [];
  const data = raw as Partial<PuzzleFragmentsPayload> | null;

  if (!data || typeof data.pack !== "string" || !data.pack) errors.push("`pack` (slug) is verplicht.");
  if (!data || !Array.isArray(data.puzzles)) errors.push("`puzzles` moet een array zijn.");

  for (const [i, puzzle] of (data?.puzzles ?? []).entries()) {
    const label = `puzzles[${i}]`;
    if (!puzzle || typeof puzzle.title !== "string" || !puzzle.title) {
      errors.push(`${label}.title is verplicht.`);
      continue;
    }
    const locales = Object.entries(puzzle.fragments ?? {});
    if (locales.length === 0) errors.push(`${label} heeft geen fragments.`);
    for (const [locale, list] of locales) {
      if (!Array.isArray(list) || list.length !== SNIPPERS_FRAGMENT_COUNT) {
        errors.push(`${label}.fragments.${locale} moet precies ${SNIPPERS_FRAGMENT_COUNT} snippers hebben.`);
        continue;
      }
      list.forEach((f, j) => {
        const where = `${label}.fragments.${locale}[${j}]`;
        if (typeof f?.text !== "string" || !f.text.trim()) errors.push(`${where}.text is leeg.`);
        if (!Array.isArray(f?.options) || f.options.length !== 3 || f.options.some((o) => typeof o !== "string" || !o.trim())) {
          errors.push(`${where}.options moet 3 niet-lege teksten hebben.`);
        }
        if (![0, 1, 2].includes(f?.correct)) errors.push(`${where}.correct moet 0, 1 of 2 zijn.`);
      });
    }
  }

  if (errors.length > 0) throw new Error(`Ongeldig snippers-bestand:\n- ${errors.join("\n- ")}`);
  return data as PuzzleFragmentsPayload;
}

export type FragmentsImportResult = { upserted: number; missingTitles: string[] };

/**
 * Upserts every fragment for the pack's puzzles (safe to re-run: same
 * puzzle/locale/position overwrites). Titles that don't match a puzzle in
 * the pack are reported, not fatal, so one typo doesn't block the rest.
 */
export async function importPuzzleFragments(
  supabase: SupabaseClient<Database>,
  payload: PuzzleFragmentsPayload
): Promise<FragmentsImportResult> {
  const { data: pack, error: packError } = await supabase
    .from("story_packs")
    .select("id")
    .eq("slug", payload.pack)
    .single();
  if (packError) throw new Error(`Pack "${payload.pack}" niet gevonden: ${packError.message}`);

  const { data: puzzles, error: puzzlesError } = await supabase.from("puzzles").select("id").eq("pack_id", pack.id);
  if (puzzlesError) throw puzzlesError;

  const { data: translations, error: translationsError } = await supabase
    .from("puzzle_translations")
    .select("puzzle_id, title")
    .eq("locale", "nl")
    .in(
      "puzzle_id",
      (puzzles ?? []).map((p) => p.id)
    );
  if (translationsError) throw translationsError;

  const idByTitle = new Map((translations ?? []).map((t) => [t.title, t.puzzle_id]));
  const missingTitles: string[] = [];
  const rows = payload.puzzles.flatMap((puzzle) => {
    const puzzleId = idByTitle.get(puzzle.title);
    if (!puzzleId) {
      missingTitles.push(puzzle.title);
      return [];
    }
    return Object.entries(puzzle.fragments).flatMap(([locale, list]) =>
      list.map((f, i) => ({
        puzzle_id: puzzleId,
        locale,
        position: i + 1,
        text: f.text,
        options: f.options,
        correct_option: f.correct,
      }))
    );
  });

  if (rows.length > 0) {
    const { error } = await supabase.from("puzzle_fragments").upsert(rows, { onConflict: "puzzle_id,locale,position" });
    if (error) throw error;
  }
  return { upserted: rows.length, missingTitles };
}
