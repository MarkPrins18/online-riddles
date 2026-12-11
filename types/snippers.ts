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
