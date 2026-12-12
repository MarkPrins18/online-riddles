/** One of my fragments this round — or, after the reveal, anyone's (with who held it). */
export type SnipperFragment = {
  pos: number;
  fragment_text: string;
  holder_id: string;
};

/** The 3 choices for one fragment on the solve screen (never which one is right). */
export type SnipperOptions = {
  pos: number;
  choices: string[];
  /** The wrong option my "Spiekbriefje" crossed out on this fragment, if any. */
  struck: number | null;
};

/** Chaos cards (see supabase/schema.sql: snipper_card_plays). */
export type SnipperCard = "whisper" | "burglary" | "freeze" | "cheat";

/** My free card this round — private, only ever my own row. */
export type SnipperCardHand = {
  room_id: string;
  round: number;
  player_id: string;
  card: SnipperCard;
  used: boolean;
};

/** A card someone played — public within the room. */
export type SnipperCardPlay = {
  id: string;
  room_id: string;
  round: number;
  player_id: string;
  card: SnipperCard;
  target_player_id: string | null;
  question_id: string | null;
  was_free: boolean;
  created_at: string;
};

export type SnipperAttempt = {
  id: string;
  room_id: string;
  round: number;
  player_id: string;
  correct_count: number;
  created_at: string;
};

export type SnipperLieFlag = {
  question_id: string;
  voter_id: string;
  room_id: string;
  created_at: string;
};
