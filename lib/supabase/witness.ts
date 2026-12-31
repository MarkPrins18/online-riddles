import { callRpc, type Client } from "./rpc";
import type { WitnessState } from "@/types/case";

export type WitnessResult = "solved" | "wrong" | "failed" | "votes_missing" | "tied" | "same_answer" | "closed";

export function getWitnessState(supabase: Client, roomId: string, locale: string): Promise<WitnessState | null> {
  return callRpc(supabase, "get_witness_state", { room_id_input: roomId, locale_input: locale });
}

export function castWitnessVote(supabase: Client, roomId: string, position: number, choice: number): Promise<void> {
  return callRpc(supabase, "cast_witness_vote", {
    room_id_input: roomId,
    position_input: position,
    choice_input: choice,
  });
}

export function submitWitnessTheory(supabase: Client, roomId: string, locale: string): Promise<WitnessResult> {
  return callRpc(supabase, "submit_witness_theory", { room_id_input: roomId, locale_input: locale });
}

export function takeWitnessHint(supabase: Client, roomId: string): Promise<void> {
  return callRpc(supabase, "take_witness_hint", { room_id_input: roomId });
}

/** Host only: pass a missing player's statements on to the others. */
export function replaceWitness(supabase: Client, roomId: string, playerId: string): Promise<void> {
  return callRpc(supabase, "replace_witness", { room_id_input: roomId, player_id_input: playerId });
}
