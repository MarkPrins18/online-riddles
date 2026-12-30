// Points are handed out by the database (resolve_case, reject_guess and
// close_accusation_vote in supabase/migrations). These are only the amounts
// the vote result shows next to each name; keep them equal to the SQL.
export const ACCUSATION_CORRECT_BONUS = 30;
export const ACCUSATION_WRONG_PENALTY = 20;

/** Biggest when the case stays unsolved and nobody saw through the saboteur, nothing when both went wrong. */
export function calculateSaboteurBonus(wasSolved: boolean, wasIdentified: boolean): number {
  if (wasIdentified) return wasSolved ? 0 : 75;
  return wasSolved ? 40 : 150;
}
