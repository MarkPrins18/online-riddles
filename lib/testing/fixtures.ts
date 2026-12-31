import type { Player } from "@/types/player";
import type { Question } from "@/types/question";
import type { Room } from "@/types/room";

// Shared rows for tests, so a new column only needs a default in one place.
const START = "2026-01-01T00:00:00.000Z";

export function makeRoom(overrides: Partial<Room> = {}): Room {
  return {
    id: "room-1", code: "ABC123", status: "playing", narrator_id: null, current_puzzle_id: "case-1", round: 0,
    round_started_at: START, played_puzzle_ids: [], round_duration_seconds: null, max_rounds: 3, pack_theme_filter: [],
    community_pack_ids: [], hardcore_mode: false, team_lives_total: null, team_lives_remaining: null, saboteur_mode: false,
    host_id: "host-1", created_at: START, revealed_at: null, rematch_code: null, coins_mode: false, game_mode: "classic",
    competitive: false, corkboard_mode: false, mood_filter: "dark", difficulty_pref: "mixed", case_is_repeat: false,
    live_rev: 0, queued_puzzle_id: null, round_has_saboteur: false, witness_attempts: 0, witness_hints: 0,
    ...overrides,
  };
}

export function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: "p1", room_id: "room-1", user_id: null, name: "Sanne", is_narrator: false, score: 0, is_host: false, is_spectator: false,
    joined_at: START, coins: 0, coins_refilled_at: START, co_narrator_puzzle: null, wants_skip_puzzle: null,
    ...overrides,
  };
}

export function makeQuestion(overrides: Partial<Question> = {}): Question {
  return {
    id: "q1", room_id: "room-1", puzzle_id: "case-1", player_id: "p1", player_name: "Sanne", text: "Is het donker?", answer: null,
    answered_at: null, custom_response: null, is_best_question: false, round: 0, created_at: START, refund_blocked: false,
    target_player_id: null, lie_confirmed: false, is_whisper: false, corrected_from: null, corrected_at: null,
    ...overrides,
  };
}
