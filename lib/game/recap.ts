import type { CaseLogEntry } from "@/types/caseLog";
import type { Guess } from "@/types/guess";
import type { Question } from "@/types/question";
import { getCaseLogForRoom } from "@/lib/supabase/caseLog";
import { getGuessesForRoom } from "@/lib/supabase/guesses";
import { getQuestionsForRoom } from "@/lib/supabase/questions";
import type { Client } from "@/lib/supabase/rpc";

export type Mention =
  | { kind: "breakthrough"; name: string; count: number }
  | { kind: "sharpest"; name: string; text: string }
  | { kind: "curious"; name: string; count: number }
  | { kind: "wildest"; name: string; text: string }
  | { kind: "tellers"; name: string };

export type EveningRecap = {
  played: number;
  solved: number;
  questionsAsked: number;
  cases: CaseLogEntry[];
  mentions: Mention[];
};

const MIN_QUESTIONS_FOR_CURIOUS = 4;
const MIN_LENGTH_FOR_WILDEST = 25;

function mostFrequent(names: string[]): { name: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length === 0 || (ranked[1] && ranked[1][1] === ranked[0][1])) return null; // a tie singles nobody out
  return { name: ranked[0][0], count: ranked[0][1] };
}

/**
 * The evening in numbers and a few honourable mentions, all read off what the
 * group did anyway: no votes, no extra taps. Kind by design: nobody is called
 * out for guessing wrong, and someone who already got a mention makes room for
 * someone else where possible.
 */
export function computeRecap(caseLog: CaseLogEntry[], guesses: Guess[], questions: Question[]): EveningRecap {
  const cases = [...caseLog].sort((a, b) => a.round - b.round);
  const mentions: Mention[] = [];
  const mentioned = new Set<string>();
  const add = (mention: Mention) => {
    mentions.push(mention);
    mentioned.add(mention.name);
  };

  const breakthrough = mostFrequent(cases.flatMap((c) => (c.outcome === "solved" && c.solver_name ? [c.solver_name] : [])));
  if (breakthrough) add({ kind: "breakthrough", ...breakthrough });

  const starred = questions.filter((q) => q.is_best_question);
  const sharpest = starred.find((q) => !mentioned.has(q.player_name)) ?? starred[0];
  if (sharpest) add({ kind: "sharpest", name: sharpest.player_name, text: sharpest.text });

  const wrong = guesses
    .filter((g) => g.status === "incorrect" && g.text.length >= MIN_LENGTH_FOR_WILDEST)
    .sort((a, b) => b.text.length - a.text.length);
  const wildest = wrong.find((g) => !mentioned.has(g.player_name)) ?? wrong[0];
  if (wildest) add({ kind: "wildest", name: wildest.player_name, text: wildest.text });

  const curious = mostFrequent(questions.map((q) => q.player_name));
  if (curious && curious.count >= MIN_QUESTIONS_FOR_CURIOUS && !mentioned.has(curious.name)) add({ kind: "curious", ...curious });

  const tellers = [...new Set(cases.flatMap((c) => (c.narrator_name ? [c.narrator_name] : [])))];
  if (tellers.length > 0) mentions.push({ kind: "tellers", name: tellers.join(", ") });

  return {
    played: cases.length,
    solved: cases.filter((c) => c.outcome === "solved").length,
    questionsAsked: cases.reduce((sum, c) => sum + c.questions_asked, 0),
    cases,
    mentions,
  };
}

export async function getEveningRecap(supabase: Client, roomId: string): Promise<EveningRecap> {
  const [caseLog, guesses, questions] = await Promise.all([
    getCaseLogForRoom(supabase, roomId),
    getGuessesForRoom(supabase, roomId),
    getQuestionsForRoom(supabase, roomId),
  ]);
  return computeRecap(caseLog, guesses, questions);
}
