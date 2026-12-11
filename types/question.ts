export type QuestionAnswer = "yes" | "no" | "irrelevant" | "custom";

export type Question = {
  id: string;
  room_id: string;
  puzzle_id: string;
  player_id: string;
  player_name: string;
  text: string;
  answer: QuestionAnswer | null;
  answered_at: string | null;
  custom_response: string | null;
  is_best_question: boolean;
  round: number;
  created_at: string;
  /** Coins mode: a "yes" the narrator marked as already known — the asker's coin is not refunded. */
  refund_blocked: boolean;
};
