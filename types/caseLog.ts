import type { PuzzleDifficulty } from "./puzzle";

export type CaseOutcome = "solved" | "unsolved";

export type CaseLogEntry = {
  id: string;
  room_id: string;
  round: number;
  puzzle_title: string;
  difficulty: PuzzleDifficulty;
  outcome: CaseOutcome;
  solver_name: string | null;
  narrator_name: string | null;
  solver_user_id: string | null;
  narrator_user_id: string | null;
  questions_asked: number;
  facts_found: number | null;
  facts_total: number | null;
  hints_used: number | null;
  puzzle_id: string | null;
  created_at: string;
};
