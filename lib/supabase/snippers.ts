import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import type { Question } from "@/types/question";
import type {
  SnipperAttempt,
  SnipperCard,
  SnipperCardHand,
  SnipperCardPlay,
  SnipperFragment,
  SnipperLieFlag,
  SnipperOptions,
} from "@/types/snippers";

type Client = SupabaseClient<Database>;

/** Host-only: sets the puzzle, round and status and deals the fragments in one transaction. */
export async function startSnippersRound(
  supabase: Client,
  roomId: string,
  puzzleId: string,
  round: number
): Promise<void> {
  const { error } = await supabase.rpc("start_snippers_round", {
    room_id_input: roomId,
    puzzle_id_input: puzzleId,
    round_input: round,
  });
  if (error) throw error;
}

/** My own fragments this round; everyone's (with holder) once the round is revealed. */
export async function getSnippers(supabase: Client, roomId: string, locale: string): Promise<SnipperFragment[]> {
  const { data, error } = await supabase.rpc("get_snippers", { room_id_input: roomId, locale_input: locale });
  if (error) throw error;
  return (data ?? []) as SnipperFragment[];
}

export async function getSnippersOptions(supabase: Client, roomId: string, locale: string): Promise<SnipperOptions[]> {
  const { data, error } = await supabase.rpc("get_snippers_options", {
    room_id_input: roomId,
    locale_input: locale,
  });
  if (error) throw error;
  return (data ?? []) as SnipperOptions[];
}

/** Puts a question to one player. The coin is taken in the database (see snippers_question_rules). */
export async function askSnippersQuestion(
  supabase: Client,
  params: {
    roomId: string;
    puzzleId: string;
    playerId: string;
    playerName: string;
    targetPlayerId: string;
    text: string;
    round: number;
    /** 🤫 card: only asker and target see question and answer until the reveal. */
    isWhisper?: boolean;
  }
): Promise<Question> {
  const { data, error } = await supabase
    .from("questions")
    .insert({
      room_id: params.roomId,
      puzzle_id: params.puzzleId,
      player_id: params.playerId,
      player_name: params.playerName,
      target_player_id: params.targetPlayerId,
      text: params.text,
      round: params.round,
      answer: null,
      is_whisper: params.isWhisper ?? false,
    })
    .select()
    .single();
  if (error) throw error;
  return data as Question;
}

export type SnippersAnswer = "yes" | "no" | "not_mine";

export async function answerSnippersQuestion(
  supabase: Client,
  questionId: string,
  answer: SnippersAnswer
): Promise<void> {
  const { error } = await supabase
    .from("questions")
    .update({ answer, answered_at: new Date().toISOString() })
    .eq("id", questionId);
  if (error) throw error;
}

/** Takes back an unanswered question after the grace period; the coin returns to the asker. */
export async function expireSnippersQuestion(supabase: Client, questionId: string): Promise<void> {
  const { error } = await supabase.rpc("expire_snippers_question", { question_id_input: questionId });
  if (error) throw error;
}

/** Returns how many of the 6 picks were right; 6 wins the round. */
export async function submitSnippersSolution(
  supabase: Client,
  playerId: string,
  locale: string,
  choices: number[]
): Promise<number> {
  const { data, error } = await supabase.rpc("submit_snippers_solution", {
    player_id_input: playerId,
    locale_input: locale,
    choices_input: choices,
  });
  if (error) throw error;
  return data as number;
}

export async function getSnipperAttempts(supabase: Client, roomId: string, round: number): Promise<SnipperAttempt[]> {
  const { data, error } = await supabase
    .from("snipper_attempts")
    .select("*")
    .eq("room_id", roomId)
    .eq("round", round)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SnipperAttempt[];
}

export async function getSnipperLieFlags(supabase: Client, roomId: string): Promise<SnipperLieFlag[]> {
  const { data, error } = await supabase.from("snipper_lie_flags").select("*").eq("room_id", roomId);
  if (error) throw error;
  return (data ?? []) as SnipperLieFlag[];
}

export async function flagSnippersLie(supabase: Client, questionId: string, voterId: string): Promise<void> {
  const { error } = await supabase.rpc("flag_snippers_lie", {
    question_id_input: questionId,
    voter_id_input: voterId,
  });
  if (error) throw error;
}

/** Burglary, freeze or cheat. Whispers are played by asking with isWhisper. Payment happens in the database. */
export async function playSnippersCard(
  supabase: Client,
  playerId: string,
  card: Exclude<SnipperCard, "whisper">,
  targetPlayerId?: string
): Promise<void> {
  const { error } = await supabase.rpc("play_snippers_card", {
    player_id_input: playerId,
    card_input: card,
    target_player_id_input: targetPlayerId,
  });
  if (error) throw error;
}

/** My free card this round (only my own row is readable). */
export async function getMyCardHand(
  supabase: Client,
  roomId: string,
  round: number
): Promise<SnipperCardHand | null> {
  const { data, error } = await supabase
    .from("snipper_card_hands")
    .select("*")
    .eq("room_id", roomId)
    .eq("round", round)
    .maybeSingle();
  if (error) throw error;
  return (data ?? null) as SnipperCardHand | null;
}

export async function getCardPlays(supabase: Client, roomId: string, round: number): Promise<SnipperCardPlay[]> {
  const { data, error } = await supabase
    .from("snipper_card_plays")
    .select("*")
    .eq("room_id", roomId)
    .eq("round", round)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SnipperCardPlay[];
}
