/** "not_mine" and "expired" only occur in Snippers mode. */
export type QuestionAnswer = "yes" | "no" | "irrelevant" | "custom" | "not_mine" | "expired";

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
  /** Snippers mode: the one player this question was put to (null in classic mode). */
  target_player_id: string | null;
  /** Snippers mode: a majority flagged this answer as a lie after the reveal. */
  lie_confirmed: boolean;
  /** Snippers "Fluistervraag": hidden from everyone but asker and target until the reveal. */
  is_whisper: boolean;
  /** The first answer, if the narrator corrected it afterwards. */
  corrected_from: QuestionAnswer | null;
  corrected_at: string | null;
};
