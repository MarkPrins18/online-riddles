import type { PuzzleDifficulty } from "./puzzle";

/** How heavy a case is. null: not labelled (older community cases). */
export type CaseMood = "mild" | "dark" | "intense";
/** What a room allows. "family" is stricter than "mild": suitable for children too. */
export type MoodFilter = "family" | "mild" | "dark" | "all";
export type DifficultyPref = "mixed" | PuzzleDifficulty;

export type SensitiveTag =
  | "death" | "grief" | "illness" | "violence" | "crime"
  | "accident" | "addiction" | "animal-harm" | "fear";

/** Everything about a case that spoils nothing. */
export type CaseCard = {
  slug: string;
  title: string;
  scenario: string;
  locale: string;
  difficulty: PuzzleDifficulty;
  mood: CaseMood | null;
  minutes: number | null;
  familyFriendly: boolean;
  tags: SensitiveTag[];
  theme: string;
  coreFacts: number;
  number: number | null;
  publishedAt: string | null;
  seen?: boolean;
};

export type CaseNote = { position: number; text: string };

/** What only the storyteller may see. Fetched on request, never rendered into a page. */
export type TellerSheet = {
  solution: string;
  core: CaseNote[];
  details: CaseNote[];
  hints: CaseNote[];
};

export type ProgressFact = {
  position: number;
  kind: "core" | "detail";
  text: string;
  found: boolean;
};

/** Key-fact progress of the room's current case, already filtered for who's asking. */
export type CaseProgress = {
  puzzleId?: string;
  total: number;
  facts: ProgressFact[];
  hints: CaseNote[];
};

export type WitnessState = {
  puzzleId: string;
  statements: Array<{ position: number; role: string; text: string | null; holders: string[] }>;
  questions: Array<{ position: number; prompt: string; options: string[]; correct: number | null }>;
  votes: Array<{ playerId: string; position: number; choice: number | null }>;
  tries: number[][];
  hints: string[];
  hintsLeft: number;
};

export type WeeklyQuestion = {
  position: number;
  text: string;
  answer: "yes" | "no" | "irrelevant" | null;
  reply: string | null;
};

export type WeeklyCase = CaseCard & {
  maxQuestions: number;
  /** The possible explanations stay hidden until this many questions are asked. */
  minQuestions: number;
  maxAttempts: number;
  questions: WeeklyQuestion[];
  /** Empty until minQuestions. `correct` and `proof` (which questions settle it) only once it's over. */
  theory: Array<{ position: number; prompt: string; options: string[]; correct: number | null; proof: number[] | null }>;
  progress: {
    asked: number[];
    hintsUsed: number;
    attempts: number;
    solved: boolean;
    finished: boolean;
    /** What the last try was missing. A wrong explanation never says which part. */
    feedback: "answers" | "proof" | null;
    /** With feedback "proof": the parts whose evidence doesn't settle it. */
    weakProof: number[];
    /** Answer and evidence for each part in turn, to carry on where you left off. */
    lastTry: number[] | null;
  };
  hints: string[];
  solution: string | null;
  nextAt: string | null;
};

export type WeeklyListItem = CaseCard & { finished: boolean; solved: boolean };

export type PrivateCase = {
  id: string;
  /** null: the link is switched off. */
  token: string | null;
  title: string;
  scenario: string;
  locale: string;
  suspended: boolean;
  createdAt: string;
} & TellerSheet;

export type ReportReason = "illogical" | "offensive" | "private_info" | "copyright" | "language" | "other";
